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

  // Modify button state
  qwebrSetInteractiveButtonState(`${messagePrefix} packages…`, false);

  // Iterate over packages
  for (let i = 0; i < packages.length; i++) {
    const activePackage = packages[i];
    const formattedMessage = `${messagePrefix} package ${i + 1} out of ${packages.length}: ${activePackage}`;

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

// webR's own script, which a restart uses again
const qwebrModule = import(qwebrCustomizedWebROptions.baseURL + "webr.mjs");

// Function to start webR with the packages the document asks for
async function qwebrStartWebR() {
  const { WebR } = await qwebrModule;

  // Populate WebR options with defaults or new values based on `webr` meta
  globalThis.mainWebR = new WebR(qwebrCustomizedWebROptions);

  // Initialization WebR
  await mainWebR.init();

  // Setup a shelter
  globalThis.mainWebRCodeShelter = await new mainWebR.Shelter();

  // Setup a pager to allow processing help documentation
  await mainWebR.evalRVoid('webr::pager_install()');

  // Setup a viewer to allow processing htmlwidgets.
  // This might not be available in old webr version
  await mainWebR.evalRVoid('try({ webr::viewer_install() })');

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

// Function to start webR, unless the page is about to reload
async function qwebrFirstStart() {
  if (qwebrIsolationWorker && await qwebrIsolate(qwebrIsolationWorker)) await new Promise(() => {});
  await qwebrStartWebR();
}

globalThis.qwebrInstance = qwebrFirstStart();

// The setup cells that have run, which R needs again after a restart
const qwebrFinishedSetup = new Set();

// Function to run a setup cell, with all of its output thrown away
globalThis.qwebrRunSetupCell = async function(entry) {
  qwebrLogRun(entry.options, entry.code);
  await mainWebR.evalRVoid(`${entry.code}`);
  qwebrFinishedSetup.add(entry);
}

// Whether the hidden cells have run, and the page has said that R is ready
globalThis.qwebrStarted = false;

// The restart in progress, if there is one. Resolves to whether R came back,
// and stays if it didn't.
globalThis.qwebrRestarting = null;

// Function to replace webR. It is the only way to end code on a page where R
// can't be interrupted, and it clears every variable.
globalThis.qwebrRestart = function() {
  qwebrRestarting ??= (async () => {
    qwebrUpdateStatusHeader("Restarting R…");
    qwebrSetInteractiveButtonState("Restarting R…", false);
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
        qwebrSetInteractiveButtonState("");
      }
      qwebrRestarting = null;
      return true;
    } catch (error) {
      console.error(error);
      qwebrUpdateStatusHeader("webR couldn't restart", "failed");
      qwebrSetInteractiveButtonState("webR couldn't restart", false);
      return false;
    }
  })();
  return qwebrRestarting;
}

// Stop timer
const initializeWebRTimerEnd = performance.now();
