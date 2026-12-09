There should be 1 list per user and when the user logs in and is authenticated then the app should show him his list only by checking user id .
.there should be 2 screens in the app the 1st should be the login screen in which email and password is asked and if the verification is successful and the user logs in then he should directly move to the habit list page.
.the list should store data about the user's habit and should also store the tick on the habit everyday and should keep a record of the streak and it  should also be saved and also be visible for the user.
 Firebase handles login in the app. The API has no /auth/login route — it only has middleware that returns 401 on bad token
other API routes should be: 
GET /habits — return this user's habits + today's check-in
POST /habits — add a habit
POST /habits/:id/checkins — tick off today
 DELETE /habits/:id
The data fields for the habit should be id, user_id, name, created_at and for a check in :id, habit_id and date (one row per habit per day, unique).
streak=count of consecutive days with a check-in ending today or yesterday. If that count is less than 3, store 0

API verifies Firebase ID token via firebase-admin. user_id = token's uid. users table row is created on first authenticated request (upsert by uid)." That also fixes the "user_id may not exist" part.

Streak storage — Keep, but simplify. Don't store streak in the DB. Compute it in GET /habits from the check-in rows. One less column, one less bug. Write: "Streak is computed per request from check-ins, not stored."

Timezone — Keep. Pick one and write it: "All dates are UTC calendar dates (YYYY-MM-DD). Client sends its local date." Don't over-engineer this today.

Ownership rules — Keep. One line: "Every habit route scopes by user_id from the token. A habit not owned by the caller returns 404." 404, not 403 — don't leak existence.

Response contracts + CORS — Keep. Add a short section:

400 invalid body (name empty)

401 missing/bad token

404 habit not owned/not found

409 duplicate check-in for that date (or just return the existing row — pick one, say which)

Enable cors() on Express
Done when I can sign in from my Iphone and I can add a habit and mark it and when I close and reopen the app the habit and check in is still there loaded from my own API.