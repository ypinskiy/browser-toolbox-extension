# Browser Toolbox — TODO

Implementation steps. Mark complete as finished.

## Steps

- [x] 1. Write PLAN.md (project overview, architecture, feature set)
- [x] 2. Write TODO.md (this file)
- [x] 3. Create manifest.json (MV3, permissions, side panel declaration)
- [x] 4. Generate icons (icon-16/48/128.png)
- [x] 5. Build side panel skeleton (sidepanel.html + sidepanel.css + status area)
- [x] 6. Feature 1: Save current window's tabs (JSON + TXT export)
- [x] 7. Feature 2: Import file and restore tabs in a new window
- [x] 8. Feature 3: View & delete cookies for the current tab
- [x] 9. Feature 4: Export cookies to Netscape cookie format file
- [x] 10. Feature 5: Full-page screenshot via chrome.debugger + PDF option
- [x] 11. Feature 6: Printer-friendly rendering (content/printer-friendly.css + inject/toggle)
- [x] 12. Feature 7: Auto-refresh timer (panel countdown + service worker alarms)
- [x] 13. Feature 8: Forced refresh with cache clear (+ optional cookie clear)
- [x] 14. Final verification pass (manifest sanity, checklist review, docs)
## UI Redesign — Tailwind design principles (v2)

- [x] 15. Rewrite sidepanel.css with semantic design tokens (colors, radius, spacing, shadows) + Tailwind component variants + focus rings + dark mode
- [x] 16. Update sidepanel.html markup (card headers with title/description, semantic button variants)
- [x] 17. Align JS-generated element classes with new design system; verify syntax
- [x] 18. Document design system in PLAN.md

## Bugfix — side panel not opening (v3)

- [x] 19. Register panel path: add "side_panel": {"default_path": "sidepanel/sidepanel.html"} to manifest.json
- [x] 20. Replace setPanelBehavior with explicit chrome.action.onClicked → sidePanel.open() + tab fallback

## UI feedback round 2 (v4)

- [x] 21. Collapsible feature cards via native <details>/<summary> accordion, collapsed by default, with chevron indicator
- [x] 22. Remove automatic window.print() call from printer mode (styles-only apply)

## Project setup (v5)

- [x] 23. Initialize git repo (main branch), add .gitignore + .gitattributes, initial commit

## Feedback round 3 (v6)

- [x] 24. Cookies: "Copy table" button copies the Netscape cookie table to clipboard
- [x] 25. Printer-friendly: rename buttons to "Enter mode" / "Exit mode", drop style wording
- [x] 26. Printer-friendly: add "Print…" button that opens the print dialog (auto-applies mode first)

## Feedback round 4 (v7)

- [x] 27. Cookies: auto-populate the list on panel load (quiet placeholder on restricted pages)
