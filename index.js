import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { requireAuth } from './auth.js';
import { query } from './db.js';

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

// 1. Health Check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Fixit API is running' });
});

// ==========================================
// USER ROUTES
// ==========================================

// Create or Update User Profile (Customer or Expert)
app.post('/api/users/me', requireAuth, async (req, res) => {
  const { 
    role, name, age, phone, service_area, qualification, experience_years 
  } = req.body;
  const uid = req.user.uid;

  if (role && !['customer', 'expert'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role.' });
  }

  try {
    const result = await query(
      `UPDATE users 
       SET role = COALESCE($1, role), 
           name = COALESCE($2, name), 
           age = COALESCE($3, age), 
           phone = COALESCE($4, phone), 
           service_area = COALESCE($5, service_area),
           qualification = COALESCE($6, qualification),
           experience_years = COALESCE($7, experience_years)
       WHERE firebase_uid = $8 
       RETURNING *`,
      [role, name, age, phone, service_area, qualification, experience_years, uid]
    );
    
    if (result.rows.length === 0) return res.status(404).json({ error: 'User not found' });
    res.json({ message: 'Profile updated', user: result.rows[0] });
  } catch (error) {
    console.error('Database Error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get Current User Profile
app.get('/api/users/me', requireAuth, async (req, res) => {
  try {
    const result = await query(
      `SELECT * FROM users WHERE firebase_uid = $1`,
      [req.user.uid]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Fetch User Error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get Expert Reviews & Average Rating
app.get('/api/experts/:expertId/reviews', requireAuth, async (req, res) => {
  try {
    const result = await query(
      `SELECT r.rating, r.comment, r.created_at, u.name AS customer_name
       FROM reviews r
       JOIN users u ON r.customer_id = u.firebase_uid
       WHERE r.expert_id = $1
       ORDER BY r.created_at DESC`,
      [req.params.expertId]
    );

    const reviews = result.rows;
    let averageRating = 0;
    if (reviews.length > 0) {
      const sum = reviews.reduce((acc, review) => acc + review.rating, 0);
      averageRating = (sum / reviews.length).toFixed(1);
    }

    res.json({ averageRating, totalReviews: reviews.length, reviews });
  } catch (error) {
    console.error('Fetch Reviews Error:', error);
    res.status(500).json({ error: 'Failed to fetch reviews' });
  }
});

// ==========================================
// JOB ROUTES
// ==========================================

// Post a New Job (Customer)
app.post('/api/jobs', requireAuth, async (req, res) => {
  const { title, description, brand, age_of_item, category, offer_price, image_url } = req.body;
  try {
    const result = await query(
      `INSERT INTO jobs (customer_id, title, description, brand, age_of_item, category, offer_price, image_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [req.user.uid, title, description, brand, age_of_item, category, offer_price, image_url]
    );
    res.status(201).json({ message: 'Job created successfully', job: result.rows[0] });
  } catch (error) {
    console.error('Job Creation Error:', error);
    res.status(500).json({ error: 'Failed to create job' });
  }
});

// Get All Open Jobs (Expert)
app.get('/api/jobs', requireAuth, async (req, res) => {
  try {
    const result = await query(`SELECT * FROM jobs WHERE status = 'open' ORDER BY created_at DESC`);
    res.json(result.rows);
  } catch (error) {
    console.error('Fetch Jobs Error:', error);
    res.status(500).json({ error: 'Failed to fetch jobs' });
  }
});

// Get Customer's Own Jobs
app.get('/api/my-jobs', requireAuth, async (req, res) => {
  try {
    const result = await query(
      `SELECT * FROM jobs WHERE customer_id = $1 ORDER BY created_at DESC`,
      [req.user.uid]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Fetch My Jobs Error:', error);
    res.status(500).json({ error: 'Failed to fetch jobs' });
  }
});

// Get Details of a Specific Job (Includes expert info if accepted)
app.get('/api/jobs/:jobId', requireAuth, async (req, res) => {
  try {
    const jobResult = await query(`SELECT * FROM jobs WHERE id = $1`, [req.params.jobId]);
    if (jobResult.rows.length === 0) return res.status(404).json({ error: 'Job not found' });
    
    const job = jobResult.rows[0];
    let expertInfo = null;

    if (job.status === 'in_progress' || job.status === 'completed') {
      const offerResult = await query(
        `SELECT o.*, u.name AS expert_name, u.phone AS expert_phone 
         FROM offers o
         JOIN users u ON o.expert_id = u.firebase_uid
         WHERE o.job_id = $1 AND o.status = 'accepted'`,
        [job.id]
      );
      if (offerResult.rows.length > 0) {
        expertInfo = offerResult.rows[0];
      }
    }

    res.json({ job, expertInfo });
  } catch (error) {
    console.error('Fetch Job Details Error:', error);
    res.status(500).json({ error: 'Failed to fetch job details' });
  }
});

// Mark Job as Completed (Expert)
app.post('/api/jobs/:jobId/complete', requireAuth, async (req, res) => {
  const { jobId } = req.params;
  try {
    const offerCheck = await query(
      `SELECT * FROM offers WHERE job_id = $1 AND expert_id = $2 AND status = 'accepted'`,
      [jobId, req.user.uid]
    );

    if (offerCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Unauthorized or job not found' });
    }

    await query(`UPDATE jobs SET status = 'completed' WHERE id = $1`, [jobId]);
    res.json({ message: 'Job marked as completed' });
  } catch (error) {
    console.error('Complete Job Error:', error);
    res.status(500).json({ error: 'Failed to complete job' });
  }
});

// Get Expert's Active Jobs
app.get('/api/expert/my-jobs', requireAuth, async (req, res) => {
  const expertId = req.user.uid;
  try {
    const result = await query(
      `SELECT j.*, u.name AS customer_name, u.phone AS customer_phone, u.service_area AS customer_area, o.total_price
       FROM jobs j
       JOIN offers o ON j.id = o.job_id
       JOIN users u ON j.customer_id = u.firebase_uid
       WHERE o.expert_id = $1 AND o.status = 'accepted' AND j.status = 'in_progress'
       ORDER BY j.created_at DESC`,
      [expertId]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Fetch Expert Active Jobs Error:', error);
    res.status(500).json({ error: 'Failed to fetch active jobs' });
  }
});

// ==========================================
// OFFER ROUTES
// ==========================================

// Send a Counter Offer (Expert)
app.post('/api/jobs/:jobId/offers', requireAuth, async (req, res) => {
  const { jobId } = req.params;
  const { labor_cost, parts_cost, note } = req.body;
  const expertId = req.user.uid;
  const total_price = parseFloat(labor_cost) + parseFloat(parts_cost || 0);

  try {
    const userCheck = await query(`SELECT is_verified::boolean as is_verified FROM users WHERE firebase_uid = $1`, [expertId]);
    
    if (!userCheck.rows[0] || userCheck.rows[0].is_verified === false) {
      return res.status(403).json({ error: 'Your account is pending admin verification. You cannot bid yet.' });
    }

    const result = await query(
      `INSERT INTO offers (job_id, expert_id, labor_cost, parts_cost, total_price, note)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [jobId, expertId, labor_cost, parts_cost || 0, total_price, note]
    );
    res.status(201).json({ message: 'Offer sent successfully', offer: result.rows[0] });
  } catch (error) {
    console.error('Offer Error:', error);
    res.status(500).json({ error: 'Failed to send offer' });
  }
});

// Get All Offers for a Specific Job (Includes Expert Rating)
app.get('/api/jobs/:jobId/offers', requireAuth, async (req, res) => {
  try {
    const result = await query(
      `SELECT o.*, 
              u.name AS expert_name, 
              u.experience_years, 
              u.qualification,
              COALESCE((SELECT ROUND(AVG(rating), 1) FROM reviews WHERE expert_id = o.expert_id), 0) AS average_rating,
              (SELECT COUNT(*) FROM reviews WHERE expert_id = o.expert_id) AS review_count
       FROM offers o
       JOIN users u ON o.expert_id = u.firebase_uid
       WHERE o.job_id = $1`,
      [req.params.jobId]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Fetch Offers Error:', error);
    res.status(500).json({ error: 'Failed to fetch offers' });
  }
});

// Accept an Offer (Customer)
app.post('/api/offers/:offerId/accept', requireAuth, async (req, res) => {
  const { offerId } = req.params;
  const customerId = req.user.uid;

  try {
    const offerResult = await query('SELECT * FROM offers WHERE id = $1', [offerId]);
    if (offerResult.rows.length === 0) return res.status(404).json({ error: 'Offer not found' });
    const offer = offerResult.rows[0];
    
    const jobResult = await query('SELECT * FROM jobs WHERE id = $1', [offer.job_id]);
    if (jobResult.rows[0].customer_id !== customerId) {
      return res.status(403).json({ error: 'Unauthorized to accept this offer' });
    }

    await query('UPDATE offers SET status = $1 WHERE id = $2', ['accepted', offerId]);
    await query('UPDATE offers SET status = $1 WHERE job_id = $2 AND id != $3', ['rejected', offer.job_id, offerId]);
    await query('UPDATE jobs SET status = $1 WHERE id = $2', ['in_progress', offer.job_id]);

    res.json({ message: 'Offer accepted successfully!' });
  } catch (error) {
    console.error('Accept Offer Error:', error);
    res.status(500).json({ error: 'Failed to accept offer' });
  }
});

// ==========================================
// REVIEW ROUTES
// ==========================================

// Leave a Review (Customer)
app.post('/api/jobs/:jobId/reviews', requireAuth, async (req, res) => {
  const { jobId } = req.params;
  const { rating, comment } = req.body;
  const customerId = req.user.uid;

  try {
    const jobResult = await query(`SELECT * FROM jobs WHERE id = $1`, [jobId]);
    if (jobResult.rows.length === 0) return res.status(404).json({ error: 'Job not found' });
    
    const job = jobResult.rows[0];
    if (job.status !== 'completed') return res.status(400).json({ error: 'Job is not completed yet' });
    if (job.customer_id !== customerId) return res.status(403).json({ error: 'Unauthorized' });

    const offerResult = await query(
      `SELECT expert_id FROM offers WHERE job_id = $1 AND status = 'accepted'`,
      [jobId]
    );
    if (offerResult.rows.length === 0) return res.status(404).json({ error: 'No accepted expert found' });
    const expertId = offerResult.rows[0].expert_id;

    await query(
      `INSERT INTO reviews (job_id, expert_id, customer_id, rating, comment) 
       VALUES ($1, $2, $3, $4, $5)`,
      [jobId, expertId, customerId, rating, comment]
    );

    res.status(201).json({ message: 'Review submitted successfully' });
  } catch (error) {
    console.error('Review Error:', error);
    res.status(500).json({ error: 'Failed to submit review' });
  }
});

// ==========================================
// ADMIN ROUTES
// ==========================================

// Get all pending experts (ADMIN ONLY)
app.get('/api/admin/pending-experts', requireAuth, async (req, res) => {
  try {
    const adminCheck = await query(`SELECT is_admin FROM users WHERE firebase_uid = $1`, [req.user.uid]);
    if (!adminCheck.rows[0] || adminCheck.rows[0].is_admin === false) {
      return res.status(403).json({ error: 'Access Denied: You are not an admin.' });
    }

    const result = await query(
      `SELECT firebase_uid, name, email, qualification, experience_years, service_area 
       FROM users WHERE role = 'expert' AND is_verified = FALSE`
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Fetch Pending Experts Error:', error);
    res.status(500).json({ error: 'Failed to fetch pending experts' });
  }
});

// Approve an expert (ADMIN ONLY)
app.post('/api/admin/approve-expert/:expertId', requireAuth, async (req, res) => {
  try {
    const adminCheck = await query(`SELECT is_admin FROM users WHERE firebase_uid = $1`, [req.user.uid]);
    if (!adminCheck.rows[0] || adminCheck.rows[0].is_admin === false) {
      return res.status(403).json({ error: 'Access Denied: You are not an admin.' });
    }

    await query(`UPDATE users SET is_verified = TRUE WHERE firebase_uid = $1`, [req.params.expertId]);
    res.json({ message: 'Expert approved successfully' });
  } catch (error) {
    console.error('Approve Expert Error:', error);
    res.status(500).json({ error: 'Failed to approve expert' });
  }
});

// ==========================================
// START SERVER
// ==========================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Fixit API running on port ${PORT}`);
});