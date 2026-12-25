// Windows in the middle of the page, such as the history, with a title above
// what they show, a button to close them next to it, and other buttons below.
(function () {
  /** An icon, which screen readers skip. Its shape is in `qwebr-icons.css`. */
  globalThis.qwebrIcon = function(name) {
    const icon = document.createElement('i');
    icon.className = 'qwebr-icon';
    icon.dataset.icon = name;
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  };

  /** A button with a cross that closes something. */
  function closeButton(label, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'qwebr-button qwebr-close';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg>';
    button.addEventListener('click', onClick);
    return button;
  }

  class QwebrDialog {
    constructor(id, title) {
      this.onClose = null;
      // Returns true if there is something else to do before closing.
      this.onEscape = null;

      this.element = document.createElement('dialog');
      this.element.id = id;
      this.element.className = 'qwebr-dialog';
      // A click on an empty part keeps the focus, and so the keys, in here.
      this.element.tabIndex = -1;

      this.heading = document.createElement('h2');
      this.heading.id = `${id}-title`;
      this.heading.textContent = title;
      this.element.setAttribute('aria-labelledby', this.heading.id);
      this.header = document.createElement('header');

      this.closer = closeButton('Close', () => this.close());
      // Otherwise the content, which comes first, opens with a focus ring.
      this.closer.autofocus = true;
      this.header.append(this.heading, this.closer);
      this.actions = document.createElement('div');
      this.actions.className = 'qwebr-dialog-actions';
      this.element.append(this.header, this.actions);

      this.element.addEventListener('keydown', (event) => {
        // Slides would turn on the arrow keys, and keep Escape for themselves.
        event.stopPropagation();
        if (event.key !== 'Escape') return;
        event.preventDefault();
        if (!this.onEscape?.()) this.close();
      });
      // Phones have a gesture that does the same.
      this.element.addEventListener('cancel', (event) => {
        if (this.onEscape?.()) event.preventDefault();
      });
      // The browser reports every end a moment later, its own ones too.
      this.element.addEventListener('close', () => this.remove());
    }

    open() {
      document.body.append(this.element);
      if (typeof this.element.showModal === 'function') this.element.showModal();
      else this.element.setAttribute('open', '');
    }

    close() {
      if (typeof this.element.close === 'function') this.element.close();
      else this.element.removeAttribute('open');
      this.remove();
    }

    remove() {
      if (this.element.open || !this.element.isConnected) return;
      this.element.remove();
      this.onClose?.();
    }
  }

  globalThis.QwebrDialog = QwebrDialog;
  globalThis.qwebrCloseButton = closeButton;
})();
