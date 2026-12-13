# Editorial topic seeder

Run `npm run migrate` in `apps/api` first. Then `cd database/seeds && npm install && npm run seed:editorial` with DATABASE_URL pointing to the MySQL database (for XAMPP: `mysql://root@127.0.0.1:3306/sakan`).

This creates exactly **200 draft article topic records with Arabic working titles**, not 200 written articles or 400 translations. No placeholder is published. Every article requires original text, human editing, English translation, sources where appropriate, and editorial approval before publication.

Re-running keeps existing editorial copy intact. Never run blindly against production.
