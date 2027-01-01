# Skalds changelog

## 0.0.4 — 2027-01-01

- **A memory limit.** Skalds can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.2 — 2026-12-16

- **Skalds, Ganso Azul's blog**, at `https://www.gansoazul.com.br/blog/`. Anyone can read it without an account; Heimdall users on Tier 2, Tier 3 and admins publish. The front page shows the newest post large and the rest in a grid, with tags, authors and search. Each post gets a geometric cover from six palettes, and **Shuffle shapes** draws another. The editor shows the post as it will look while you write, keeps your unpublished draft in your browser, and publishes at once. Delete has **Undo** for 10 minutes. Bylines show your display name as it was at your first post; your username never appears. No comments and no images in this version. **Your data** downloads your own posts as one file, and loads them back.
- **By hand:** install the public site's update first (`sudo bash ~/gansoazul-www/install.sh`), so the `www` site picks up the blog, and Heimdall's update, so it knows modules in folders.
