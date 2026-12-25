// Function to install a single package
async function qwebrInstallRPackage(packageName) {
  await mainWebR.evalRVoid(`webr::install('${packageName}');`);
}

// Function to load a single package
async function qwebrLoadRPackage(packageName) {
  await mainWebR.evalRVoid(`require('${packageName}', quietly = TRUE)`);
}

// Generic function to process R packages
async function qwebrProcessRPackagesWithStatus(packages, processType) {
  // Switch between contexts
  const messagePrefix = processType === 'install' ? 'Installing' : 'Loading';

  // Iterate over packages
  for (let i = 0; i < packages.length; i++) {
    const activePackage = packages[i];
    const formattedMessage = `${messagePrefix} ${activePackage} (${i + 1} of ${packages.length})`;

    // Display the update in the document status
    qwebrUpdateStatusHeader(formattedMessage);

    // Display the update in non-active areas
    qwebrUpdateStatusMessage(formattedMessage);

    // Run package installation
    if (processType === 'install') {
      await qwebrInstallRPackage(activePackage);
    } else {
      await qwebrLoadRPackage(activePackage);
    }
  }

  // Clean slate
  if (processType === 'load') {
    await mainWebR.flush();
  }
}

// Start a timer
const initializeWebRTimerStart = performance.now();

// Function to tell whether R can wait until a reader uses it. It can't if a cell runs
// by itself and shows what comes out. By default it waits if every cell is hidden at
// first, as those are that panelize puts behind a "Try it" button. Slides that aren't
// showing are hidden as well, which doesn't count.
function qwebrCanWait() {
  const cells = qwebrCellDetails.filter(({ options }) => options.context !== 'setup');
  const runsByItself = ({ options }) => options.context === 'output' || options.autorun === 'true';
  if (qwebrLoadOnDemand === 'false' || !cells.length || cells.some(runsByItself)) return false;
  return qwebrLoadOnDemand === 'true'
    || cells.every(({ id }) => document.getElementById(`qwebr-insertion-location-${id}`)?.closest('[hidden]:not(section)'));
}
const qwebrWaits = globalThis.qwebrWaits = qwebrCanWait();

// webR's own script, which a restart uses again
let qwebrModule;
const qwebrImport = () => qwebrModule ??= import(qwebrCustomizedWebROptions.baseUrl + "webr.mjs");
if (!qwebrWaits) qwebrImport();

// Now and then a connection crawls for no reason the reader can do anything about,
// while a new one is many times faster. This is how long webR may take to start,
// in milliseconds, before the page looks into it.
globalThis.qwebrPatience ??= 15000;

// The files of webR that take longest to download
const qwebrLargeFiles = ['R.wasm', 'libRblas.so', 'libRlapack.so'];

function qwebrAfter(ms, value) {
  return new Promise((resolve) => setTimeout(resolve, ms, value));
}

// Function to download webR's large files again, over another connection. Tells
// whether all of them came within `ms`. If so, starting again finds them in the
// browser's cache. If the reader's own connection is slow, a second download is no
// faster, so it soon ends, to leave the bandwidth to the first.
//
// Chrome, Edge and Safari don't use the same connection for requests with and
// without credentials. The page may not read the answers to these, and only finds
// out that they are complete by putting them somewhere.
async function qwebrDownloadAgain(ms) {
  const downloads = new AbortController();
  const timer = setTimeout(() => downloads.abort(), ms);
  const name = 'quarto-webr-downloads';
  try {
    const store = await caches.open(name);
    await Promise.all(qwebrLargeFiles.map(async (file) => {
      const url = qwebrCustomizedWebROptions.baseUrl + file;
      const response = await fetch(url, { mode: 'no-cors', credentials: 'include', cache: 'reload', signal: downloads.signal });
      await store.put(url, response);
    }));
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    downloads.abort();
    globalThis.caches?.delete(name).catch(() => {});
  }
}

// What webR's worker needs on a page opened from disk. Safari doesn't let a worker
// read blobs there, and webR keeps R's packages in them. So the worker remembers
// what it put into each. Other browsers can read them, and are left alone.
function qwebrRememberBlobs() {
  const reader = FileReaderSync.prototype;
  const { slice } = Blob.prototype;
  const { readAsArrayBuffer } = reader;
  try {
    new FileReaderSync().readAsArrayBuffer(new Blob(["R"]));
    return;
  } catch { /* what follows is for this one */ }
  const known = new WeakMap();
  Blob.prototype.slice = function(start, end, type) {
    const part = slice.call(this, start, end, type);
    if (known.has(this)) known.set(part, known.get(this).subarray(start, end));
    return part;
  };
  reader.readAsArrayBuffer = function(blob) {
    return known.has(blob) ? known.get(blob).slice().buffer : readAsArrayBuffer.call(this, blob);
  };
  self.Blob = class extends Blob {
    constructor(parts = [], options) {
      super(parts, options);
      if (parts.length === 1 && parts[0] instanceof ArrayBuffer) known.set(this, new Uint8Array(parts[0]));
    }
  };
}

// Function to create webR. A page opened from disk has no origin, and webR fails in
// Firefox when it compares its own address with that. So on such a page it gets to
// see the same address twice, and then asks for its worker at once.
function qwebrCreateWebR(WebR) {
  if (location.protocol !== "file:") return new WebR(qwebrCustomizedWebROptions);
  const { URL, Worker } = globalThis;
  globalThis.URL = function() { return location; };
  globalThis.Worker = function(url) {
    const script = `(${qwebrRememberBlobs})();\nimportScripts(${JSON.stringify(url)});`;
    return new Worker(URL.createObjectURL(new Blob([script], { type: "text/javascript" })));
  };
  try {
    return new WebR(qwebrCustomizedWebROptions);
  } finally {
    Object.assign(globalThis, { URL, Worker });
  }
}

// Function to start webR, and start it again if it got stuck on the way. The page
// can't see webR's downloads. But if the files came over another connection in the
// meantime, then its own is stuck.
async function qwebrInitialize(WebR) {
  let ready = false;
  const start = async () => {
    // Populate WebR options with defaults or new values based on `webr` meta
    globalThis.mainWebR = qwebrCreateWebR(WebR);
    await mainWebR.init();
    return ready = true;
  };
  const started = start();
  let stuck = false;
  // Slow connections shouldn't be asked too often.
  for (let patience = qwebrPatience; !stuck; patience *= 2) {
    if (await Promise.race([started, qwebrAfter(patience, false)])) return;
    qwebrUpdateStatusHeader('Still loading R. The connection seems slow.');
    stuck = await Promise.race([started, qwebrDownloadAgain(patience / 3)]);
  }
  // It may have made it in the meantime.
  if (ready) return;
  // This also ends its downloads, which hold up what else goes over the connection.
  mainWebR.close();

  // Once has to do. Private windows don't keep files this large, so there it starts
  // over on the same connection, and would lose what has come so far each time.
  const again = start();
  if (await Promise.race([again, qwebrAfter(2 * qwebrPatience, false)])) return;
  qwebrUpdateStatusHeader('Still loading R. Reopening the browser can help.');
  await again;
}

// Function to start webR with the packages the document asks for
async function qwebrStartWebR() {
  const { WebR } = await qwebrImport();

  // Initialization WebR
  await qwebrInitialize(WebR);

  // Add the R code that the page calls
  for (const { textContent } of document.querySelectorAll('.qwebr-r-source')) {
    await mainWebR.evalRVoid(textContent);
  }

  // Setup a shelter
  globalThis.mainWebRCodeShelter = await new mainWebR.Shelter();

  // Setup a pager to allow processing help documentation
  await mainWebR.evalRVoid('webr::pager_install()');

  // Setup a viewer to allow processing htmlwidgets.
  // This might not be available in old webr version
  await mainWebR.evalRVoid('try({ webr::viewer_install() })');

  // Download the help of a package only for its own topics
  await mainWebR.evalRVoid('try(.qwebr$search_less_help(), silent = TRUE)');

  // Have readline() and menu() ask the reader
  await mainWebR.evalRVoid('.qwebr$ask_readers()');

  // Override the existing install.packages() to use webr::install()
  await mainWebR.evalRVoid('webr::shim_install()');

  // Specify the repositories to pull from
  // Note: webR does not use the `repos` option, but instead uses `webr_pkg_repos`
  // inside of `install()`. However, other R functions still pull from `repos`.
  await mainWebR.evalRVoid(`
    options(
      webr_pkg_repos = c(${qwebrPackageRepoURLS.map(repoURL => `'${repoURL}'`).join(',')}),
      repos = c(${qwebrPackageRepoURLS.map(repoURL => `'${repoURL}'`).join(',')})
    )
  `);

  // Check to see if any packages need to be installed
  if (qwebrSetupRPackages) {
    // Obtain only a unique list of packages
    const uniqueRPackageList = Array.from(new Set(qwebrInstallRPackagesList));

    // Install R packages one at a time (either silently or with a status update)
    await qwebrProcessRPackagesWithStatus(uniqueRPackageList, 'install');

    if (qwebrAutoloadRPackages) {
      // Load R packages one at a time (either silently or with a status update)
      await qwebrProcessRPackagesWithStatus(uniqueRPackageList, 'load');
    }
  }
}

// Function to wait until a reader clicks into some code, or something is to run
function qwebrFirstUse() {
  return new Promise((resolve) => {
    const onFocus = ({ target }) => {
      if (target.closest('.qwebr-editor')) qwebrUse();
    };
    document.addEventListener('focusin', onFocus);
    globalThis.qwebrUse = () => {
      globalThis.qwebrUse = undefined;
      document.removeEventListener('focusin', onFocus);
      qwebrUpdateStatusHeader("Loading R…");
      resolve();
    };
  });
}

// Function to start webR, unless the page is about to reload
async function qwebrFirstStart() {
  if (qwebrWaits) qwebrUpdateStatusHeader("Loads when you run code", "idle");
  if (qwebrIsolationWorker && await qwebrIsolate(qwebrIsolationWorker)) await new Promise(() => {});
  // From here on, cells wait for R.
  qwebrSetInteractiveButtonState("");
  if (qwebrWaits) await qwebrFirstUse();
  await qwebrStartWebR();
}

globalThis.qwebrInstance = qwebrFirstStart();

// The setup cells that have run, which R needs again after a restart
const qwebrFinishedSetup = new Set();

// Function to run a setup cell, with all of its output thrown away
globalThis.qwebrRunSetupCell = async function(entry) {
  qwebrLogRun(entry.options, entry.code);
  await mainWebR.evalRVoid(qwebrCallR('set_up', `${entry.code}`, ...qwebrPlaceOf(entry.options)));
  qwebrFinishedSetup.add(entry);
}

// Whether the cells that the page runs by itself have run, and it has said that R is ready
globalThis.qwebrStarted = false;

// The restart in progress, if there is one. Resolves to whether R came back,
// and stays if it didn't.
globalThis.qwebrRestarting = null;

// Function to replace webR. It is the only way to end code on a page where R
// can't be interrupted, and it clears every variable.
globalThis.qwebrRestart = function() {
  qwebrRestarting ??= (async () => {
    qwebrUpdateStatusHeader("Restarting R…");
    qwebrPanel.restarting();
    qwebrClearRunNumbers();
    qwebrLogRestart();
    try {
      mainWebR.close();
      await qwebrStartWebR();
      for (const entry of [...qwebrFinishedSetup]) {
        await qwebrRunSetupCell(entry);
      }
      // During startup there are still hidden cells to run.
      if (qwebrStarted) {
        qwebrMarkReady();
      }
      qwebrRestarting = null;
      return true;
    } catch (error) {
      console.error(error);
      qwebrUpdateStatusHeader("R couldn't restart", "failed");
      qwebrSetInteractiveButtonState("R couldn't restart", false);
      return false;
    }
  })();
  return qwebrRestarting;
}

// Stop timer
const initializeWebRTimerEnd = performance.now();
