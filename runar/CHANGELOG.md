# Runar changelog

## 0.0.6 — 2027-01-01

- **A memory limit.** Runar can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.4 — 2027-01-01

- **Safer pages.** A page with certain HTML typed in it could show some of it as real HTML, such as a picture or a link, instead of as the text typed. It is always text now, in the wiki and in the editor's preview.

## 0.0.2 — 2026-12-16

- **Runar, Ganso Azul's wiki**, at `https://www.gansoazul.com.br/wiki/`. Anyone can read it without an account; Heimdall users on Tier 2, Tier 3 and admins write. Pages are Markdown, with tables and lists, and `[[Page name]]` links one page to another: a link to a page nobody has written yet shows in vermilion and opens the editor for it. Each page lists the pages that link to it. The sidebar has every page from A to Z and the latest changes; search finds words in titles and text.
- **Every version is kept**, and the history is public: who saved each version and when, what they said changed, the version itself, and its changes line by line. Anyone who can edit can restore an old version, which becomes a new one. Names in the history are the display name you had at your first edit; your username never appears.
- **The editor** shows the page as it will look while you type, has buttons for bold, headings, links and the like, saves with Ctrl+S, and keeps your unsaved words in your browser. If someone else saved the page while you were editing, it asks before saving over their version, which stays in the history.
- **Only admins delete pages**, with **Undo**; a deleted page can be brought back, with its history, for 30 days, from **Deleted pages** at the foot of the wiki.
- **Your data** downloads every version you wrote as one file. There is no import: pages belong to everyone who wrote them.
- No uploads or images in this version. At most 60 changes an hour per person.
- **By hand:** after installing Runar, update the public site (`sudo bash ~/gansoazul-www/install.sh`), which takes down the "Coming soon" page at `/wiki/`.
