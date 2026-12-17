const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth');
const {
  createOrderSchema,
  idParamSchema,
  listOrdersQuerySchema,
  validateBody,
  validateParams,
  validateQuery,
} = require('../middleware/validate');
const orderService = require('../services/order.service');

const router = express.Router();

router.use(authenticate);

// Admin: list orders with optional status filter, search, and pagination
router.get('/', requireRole('ADMIN'), validateQuery(listOrdersQuerySchema), async (req, res, next) => {
  try {
    const result = await orderService.listOrders(req.query);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Admin OR owning Rider: view single order (ownership enforced inside getOrderById)
router.get(
  '/:id',
  requireRole('ADMIN', 'RIDER'),
  validateParams(idParamSchema),
  async (req, res, next) => {
    try {
      const order = await orderService.getOrderById(req.params.id, req.user);
      res.json({ order });
    } catch (err) {
      next(err);
    }
  }
);

// Admin: create a new order
router.post('/', requireRole('ADMIN'), validateBody(createOrderSchema), async (req, res, next) => {
  try {
    const order = await orderService.createOrder(req.body);
    res.status(201).json({ order });
  } catch (err) {
    next(err);
  }
});

// Admin: accept a placed order (auto-assigns nearest free rider in same DB transaction)
router.patch(
  '/:id/accept',
  requireRole('ADMIN'),
  validateParams(idParamSchema),
  async (req, res, next) => {
    try {
      const order = await orderService.acceptOrder(req.params.id);
      res.json({ order });
    } catch (err) {
      next(err);
    }
  }
);

// Admin: cancel an order (allowed only when placed or accepted)
router.patch(
  '/:id/cancel',
  requireRole('ADMIN'),
  validateParams(idParamSchema),
  async (req, res, next) => {
    try {
      const order = await orderService.cancelOrder(req.params.id);
      res.json({ order });
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
