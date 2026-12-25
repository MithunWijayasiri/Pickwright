// Multi-pick stopped by the shortcut reaches the clipboard, with focus in the page and in the panel.
const assert = require('assert');

const EXPECTED = [
  "getByTestId('submit-btn'); // submitBtn",
  "getByRole('textbox', { name: 'Email Address' }); // emailAddressInput",
].join('\n');

module.exports = async (s) => {
  const picking = () => s.page(`Boolean(document.getElementById('pickwright-highlight'))`);

  for (const [host, focus] of [
    ['127.0.0.1', 'page'],
    ['127.0.0.1', 'panel'],
    ['insecure.test', 'panel'],
  ]) {
    await s.goto(s.url(host));
    await s.writeClipboard('not copied yet');
    await s.until(() => s.panel(`Boolean(${s.button('Pick multiple')})`), 'panel idle');
    await s.clickPanel(s.button('Pick multiple'));
    await s.until(picking, 'picker on');
    await s.clickPage(`document.getElementById('testid-button')`);
    await s.clickPage(`document.getElementById('email-field')`);
    if (focus === 'panel') {
      await s.clickPanel(`document.querySelector('.group-title')`);
      // Firefox lets the page write the clipboard for a few seconds after a click on it.
      await s.until(() => s.page('!navigator.userActivation.isActive'), 'page activation expired');
    }
    assert.equal(
      await s.panel('document.hasFocus()'),
      focus === 'panel',
      'focus is where expected',
    );

    await s.pressShortcut();
    await s.until(async () => !(await picking()), 'picker off');
    // The last pick's toast stays until the copy finishes.
    const toast = await s.until(async () => {
      const text = await s.page(`document.getElementById('pickwright-toast')?.textContent`);
      return /\d locators/.test(text) && text;
    }, 'summary toast');
    await s.sleep(300);
    const clipboard = await s.readClipboard();
    s.log(`${host}, focus in ${focus}`, { toast, clipboard });
    assert.equal(clipboard, EXPECTED);
    assert.match(toast, focus === 'panel' ? /Saved 2 locators/ : /Copied 2 locators/);
  }
};
