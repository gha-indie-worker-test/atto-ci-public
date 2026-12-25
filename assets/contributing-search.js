/* Contributing page: section search + quick-jump filter.
   No dependencies; progressive enhancement — without JS the full
   page and all anchor links still work. */
(function () {
  "use strict";

  var input = document.getElementById("contrib-search");
  if (!input) return;

  var cards = Array.prototype.slice.call(
    document.querySelectorAll("#contrib-sections > section.contrib-card")
  );
  var status = document.getElementById("contrib-status");
  var chips = Array.prototype.slice.call(
    document.querySelectorAll(".contrib-chip")
  );

  function normalize(s) {
    return (s || "").toLowerCase();
  }

  function haystack(card) {
    // Search across the card's title, keywords attribute, and body text.
    return normalize(
      card.getAttribute("data-keywords") +
        " " +
        card.textContent
    );
  }

  var haystacks = cards.map(haystack);

  function applyFilter() {
    var q = normalize(input.value).trim();
    var terms = q ? q.split(/\s+/) : [];
    var firstMatch = null;
    var visible = 0;

    cards.forEach(function (card, i) {
      var show =
        terms.length === 0 ||
        terms.every(function (t) {
          return haystacks[i].indexOf(t) !== -1;
        });
      card.hidden = !show;
      if (show) {
        visible++;
        if (!firstMatch) firstMatch = card;
      }
    });

    chips.forEach(function (chip) {
      var anchor = chip.querySelector('a[href^="#"]');
      var target = anchor ? document.getElementById(anchor.getAttribute("href").slice(1)) : null;
      chip.hidden = target ? target.hidden : false;
    });

    if (status) {
      status.textContent =
        terms.length === 0
          ? ""
          : visible === 0
            ? "No matching sections."
            : visible === 1
              ? "1 matching section."
              : visible + " matching sections.";
    }

    // Enter jumps to the first visible match.
    return firstMatch;
  }

  input.addEventListener("input", applyFilter);

  input.addEventListener("keydown", function (ev) {
    if (ev.key === "Enter") {
      ev.preventDefault();
      var target = applyFilter();
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        var heading = target.querySelector("h2");
        if (heading) {
          heading.setAttribute("tabindex", "-1");
          heading.focus({ preventScroll: true });
        }
      }
    } else if (ev.key === "Escape") {
      input.value = "";
      applyFilter();
    }
  });

  // Chip click: clear the filter so the target is visible, then jump.
  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      if (input.value) {
        input.value = "";
        applyFilter();
      }
    });
  });
})();