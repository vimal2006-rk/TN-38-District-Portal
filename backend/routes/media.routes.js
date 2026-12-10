const express = require('express');
const router = express.Router();
const { serveMediaById } = require('../controllers/media.controller');

router.get('/thumb/:id', (req, res, next) => {
  if (!req.query.w) req.query.w = '480';
  return serveMediaById(req, res, next);
});

router.get('/:id', serveMediaById);

module.exports = router;
