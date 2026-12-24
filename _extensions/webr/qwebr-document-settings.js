// Document level settings ----

// Determine if we need to install R packages
globalThis.qwebrInstallRPackagesList = [{{INSTALLRPACKAGESLIST}}];

// Specify possible locations to search for the repository
globalThis.qwebrPackageRepoURLS = [{{RPACKAGEREPOURLS}}];

// Check to see if we have an empty array, if we do set to skip the installation.
globalThis.qwebrSetupRPackages = !(qwebrInstallRPackagesList.indexOf("") !== -1);
globalThis.qwebrAutoloadRPackages = {{AUTOLOADRPACKAGES}};

// Display a startup message?
globalThis.qwebrShowStartupMessage = {{SHOWSTARTUPMESSAGE}};
globalThis.qwebrShowHeaderMessage = {{SHOWHEADERMESSAGE}};

// Mark R cells with a logo: "auto" on pages that also have Python cells, "true" or "false"
globalThis.qwebrShowLanguageLogo = "{{SHOWLANGUAGELOGO}}";

// Load R once a reader uses it: "auto" on pages where every cell is hidden at first, "true" or "false"
globalThis.qwebrLoadOnDemand = "{{LOADONDEMAND}}";

// The service worker that isolates the page, or null
globalThis.qwebrIsolationWorker = {{ISOLATIONWORKER}};

// Describe the webR settings that should be used
globalThis.qwebrCustomizedWebROptions = {
  "baseUrl": "{{BASEURL}}",
  "serviceWorkerUrl": "{{SERVICEWORKERURL}}",
  "homedir": "{{HOMEDIR}}", 
  "channelType": "{{CHANNELTYPE}}"
};

// Store cell data
globalThis.qwebrCellDetails = {{QWEBRCELLDETAILS}};
