const express = require('express');
const router = express.Router();
const { 
  login, 
  logout,
  activateAccount,
  getRolePermissions,
  updateRolePermissions,
  getCurrentUserPermissions
} = require('../controllers/authController');
const { verifyToken, checkRole } = require('../middleware/authMiddleware');
const { authLimiter } = require('../middleware/rateLimiter');

/**
 * @swagger
 * tags:
 *   name: Authentication
 *   description: User Authentication and Permissions
 */

/**
 * @swagger
 * /auth/login:
 *   post:
 *     summary: Log in a user
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - identifier
 *               - password
 *             properties:
 *               identifier:
 *                 type: string
 *                 example: 'admin@school.com'
 *               password:
 *                 type: string
 *                 example: 'admin'
 *     responses:
 *       200:
 *         description: Logged in successfully
 *       400:
 *         description: Invalid email or password
 */
router.post('/login', authLimiter, login);
router.post('/activate', authLimiter, activateAccount);

/**
 * @swagger
 * /auth/logout:
 *   post:
 *     summary: Log out the current user
 *     tags: [Authentication]
 *     responses:
 *       200:
 *         description: Logged out successfully
 */
router.post('/logout', logout);



/**
 * @swagger
 * /auth/permissions:
 *   get:
 *     summary: Get all role permissions
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       200:
 *         description: List of permissions
 */
router.get('/permissions', verifyToken, checkRole(['SuperAdmin', 'Admin']), getRolePermissions);

/**
 * @swagger
 * /auth/permissions:
 *   post:
 *     summary: Update role permissions
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               role:
 *                 type: string
 *               permissions:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Permissions updated successfully
 */
router.post('/permissions', verifyToken, checkRole(['SuperAdmin']), updateRolePermissions);

/**
 * @swagger
 * /auth/permissions/me:
 *   get:
 *     summary: Get current user's permissions
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *       - cookieAuth: []
 *     responses:
 *       200:
 *         description: List of permissions for the logged-in user
 */
router.get('/permissions/me', verifyToken, getCurrentUserPermissions);

module.exports = router;