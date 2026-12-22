// Function to tell whether a color, as the browser reports it, is a dark one
function qwebrIsDarkColor(color) {
    const [red, green, blue, alpha = 1] = (color.match(/[\d.]+/g) || []).map(Number);
    return blue !== undefined && alpha > 0 && 0.299 * red + 0.587 * green + 0.114 * blue < 128;
}

// Function to tell whether the page is dark. Quarto's label on the body only
// counts when the page has a light/dark toggle: with a single theme it says
// `quarto-light` regardless, so look at the page itself.
function qwebrIsDark() {
    if (document.body.classList.contains('quarto-dark')) return true;
    if (document.querySelector('link.quarto-color-alternate')) return false;
    return qwebrIsDarkColor(getComputedStyle(document.body).backgroundColor);
}

// Function to pick the Monaco Editor theme that matches the page
globalThis.qwebrMonacoTheme = function() {
    return qwebrIsDark() ? 'vs-dark' : 'vs';
}

// Function to tell our styles about a page whose only theme is dark, and to
// update all Monaco Editors on the page when the body's classes change
globalThis.qwebrWatchTheme = function() {
    if (!document.body.classList.contains('quarto-dark') && qwebrIsDark()) {
        document.body.classList.add('qwebr-dark');
    }

    const observer = new MutationObserver(() => {
        const theme = qwebrMonacoTheme();
        qwebrEditorInstances.forEach((editorInstance) => editorInstance.updateOptions({ theme }));
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

qwebrWatchTheme();
