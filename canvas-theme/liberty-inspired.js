/* Local-only Canvas header for comparison with Liberty's public Canvas shell.
   The university logo is deliberately not used. */
(() => {
  const links = [
    ['Online', 'https://www.liberty.edu/online/'],
    ['Residential', 'https://www.liberty.edu/residential/'],
    ['Athletics', 'https://www.liberty.edu/athletics/'],
    ['Alumni', 'https://www.liberty.edu/alumni/'],
    ['Parents', 'https://www.liberty.edu/residential/parents/'],
  ];
  const actions = [
    ['Request Info', 'https://www.liberty.edu/request-information/'],
    ['Apply Now', 'https://apply.liberty.edu/'],
    ['Visit Us', 'https://www.liberty.edu/residential/visit-us/'],
    ['Create Guest Account', 'https://idp.liberty.edu/guest/fgB2BReg'],
  ];

  function addLinks(parent, items) {
    for (const [label, href] of items) {
      const anchor = document.createElement('a');
      anchor.textContent = label;
      anchor.href = href;
      parent.append(anchor);
    }
  }

  function install() {
    if (!document.querySelector('#header') || document.querySelector('#local-canvas-utility')) return false;

    const bar = document.createElement('nav');
    bar.id = 'local-canvas-utility';
    bar.setAttribute('aria-label', 'University links');

    const brand = document.createElement('span');
    brand.className = 'local-canvas-utility__brand';
    brand.textContent = 'Canvas LMS';
    bar.append(brand);

    const sites = document.createElement('div');
    sites.className = 'local-canvas-utility__sites';
    addLinks(sites, links);
    bar.append(sites);

    const ctas = document.createElement('div');
    ctas.className = 'local-canvas-utility__actions';
    addLinks(ctas, actions);

    const signIn = document.createElement('a');
    signIn.className = 'local-canvas-utility__sign-in';
    signIn.href = '/login';
    signIn.textContent = 'Sign In';
    ctas.append(signIn);
    bar.append(ctas);

    document.body.prepend(bar);

    for (const [header, className] of [
      [document.querySelector('#header'), 'local-canvas-sign-in--tablet'],
      [document.querySelector('#mobile-header'), 'local-canvas-sign-in--mobile'],
    ]) {
      if (!header) continue;
      const compactSignIn = signIn.cloneNode(true);
      compactSignIn.className = `local-canvas-sign-in ${className}`;
      header.append(compactSignIn);
    }
    return true;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', install, { once: true });
  } else {
    install();
  }
})();
