// APP BANNERS, TAKEN AT THE PAGE'S START (B-640, 2026-11-28). Safari on an iPhone draws its open-in-the-app banner from a tag the
// site puts in its page (`<meta name="apple-itunes-app">`). The App banners setting (B-615) took the tag out only after the
// settings were read, a moment after the page had started, and the banner still came (the owner's word, with a picture from
// nbcnews.com). This file reads no setting: the background page registers it for the sites where the setting is on (bg.js,
// bannerApply), so it runs at the start of the page and takes the tag as the page's reader puts it in. What it took is handed to
// report.js (applyAppBanner), which knows the settings and puts the tag back where the banner is wanted. Top frame only.
(function () {
  if (window !== window.top || window.__prismBannerEarly) return;
  var TAG = "meta[name='apple-itunes-app' i]", st = window.__prismBannerEarly = { held: [], obs: null, at: 0, state: "", ran: 0 };
  try { st.ran = Math.round(performance.now()); } catch (e0) {}
  function take() {
    try {
      document.querySelectorAll(TAG).forEach(function (m) {
        if (!st.at) { try { st.at = Math.round(performance.now()); st.state = document.readyState; } catch (e1) {} }
        st.held.push({ el: m, parent: m.parentNode }); m.remove();
      });
    } catch (e) {}
  }
  take();
  try {
    st.obs = new MutationObserver(take);
    st.obs.observe(document.documentElement || document, { childList: true, subtree: true });
    setTimeout(function () { if (st.obs) { try { st.obs.disconnect(); } catch (e2) {} st.obs = null; } }, 15000);   // report.js has taken over long before
  } catch (e3) {}
})();
