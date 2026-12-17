const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth');
const orderService = require('../services/order.service');

const router = express.Router();

router.use(authenticate, requireRole('ADMIN'));

router.get('/', async (req, res, next) => {
  try {
    const { status, riderId, search, activeOnly } = req.query;
    const orders = await orderService.listOrders({ status, riderId, search, activeOnly });
    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const order = await orderService.getOrderById(req.params.id, req.user);
    res.json({ order });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const order = await orderService.createOrder(req.body);
    res.status(201).json({ order });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/accept', async (req, res, next) => {
  try {
    const order = await orderService.acceptOrder(req.params.id);
    res.json({ order });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/cancel', async (req, res, next) => {
  try {
    const order = await orderService.cancelOrder(req.params.id);
    res.json({ order });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
