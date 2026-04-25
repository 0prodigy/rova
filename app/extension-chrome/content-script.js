/**
 * Jobright content script.
 *
 * Injects a floating "Tailor & save to Jobright" button on supported job
 * pages. Clicking it grabs the URL, the page title, a best-effort company
 * guess, and the visible JD text, and POSTs to the Jobright save endpoint.
 */
(function () {
  const ENDPOINT =
    (window.JOBRIGHT_ENDPOINT) ||
    "http://localhost:3000/api/jobright/extension/save";

  function guessCompany() {
    // LinkedIn JD pages usually have a `.topcard__org-name-link` etc; fall
    // back to a meta tag, then to the host.
    const sel = document.querySelector(
      "[data-testid='job-details-jobs-unified-top-card__company-name'] a, " +
      ".topcard__org-name-link, .jobs-unified-top-card__company-name a, " +
      ".company-name, .posting-headline a",
    );
    if (sel && sel.textContent) return sel.textContent.trim();
    const meta = document.querySelector("meta[property='og:site_name']");
    if (meta) return meta.getAttribute("content");
    return location.hostname.replace(/^www\./, "");
  }

  function guessJdText() {
    const sel = document.querySelector(
      ".jobs-description__container, .show-more-less-html, " +
      "#job_description, .job-description, .opening, .posting-page",
    );
    if (sel) return (sel.innerText || "").slice(0, 8000);
    return document.body.innerText.slice(0, 4000);
  }

  function inject() {
    if (document.getElementById("jobright-fab")) return;
    const btn = document.createElement("button");
    btn.id = "jobright-fab";
    btn.textContent = "+ Tailor & save to Jobright";
    Object.assign(btn.style, {
      position: "fixed",
      right: "18px",
      bottom: "18px",
      zIndex: "2147483647",
      padding: "10px 16px",
      borderRadius: "999px",
      border: "1px solid #1FA88B",
      background: "#34E0BB",
      color: "#062018",
      fontSize: "13px",
      fontWeight: "600",
      fontFamily: "system-ui, sans-serif",
      cursor: "pointer",
      boxShadow: "0 6px 20px rgba(0,0,0,0.4)",
    });
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "Saving…";
      try {
        const res = await fetch(ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: location.href,
            title: document.title.split(" | ")[0] || document.title,
            company: guessCompany(),
            jd_text: guessJdText(),
          }),
        });
        if (!res.ok) throw new Error("HTTP " + res.status);
        btn.textContent = "Saved ✓";
        setTimeout(() => {
          btn.textContent = "+ Tailor & save to Jobright";
          btn.disabled = false;
        }, 2000);
      } catch (e) {
        btn.textContent = "Failed — sign in?";
        setTimeout(() => {
          btn.textContent = "+ Tailor & save to Jobright";
          btn.disabled = false;
        }, 2500);
      }
    });
    document.body.appendChild(btn);
  }

  // SPA route changes (LinkedIn, Workday) — observe + retry.
  inject();
  const obs = new MutationObserver(() => inject());
  obs.observe(document.documentElement, { childList: true, subtree: true });
})();
