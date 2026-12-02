import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { productService } from '../services/product.service.js';
import {requireRole} from "../middlewares/role.middleware";
import {nuvemshopService} from "../services/nuvemshop.service";
import { ProductSchema } from '../schemas/product.schema.js';
import { z } from "zod";
import { csrfProtection } from "../middlewares/csrf.middleware.js";
import { clampLimit, clampPage } from "../lib/config.js";
import type { ProductListFilters } from "../repositories/product.repository.js";

export const productRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook('preHandler', csrfProtection());

  fastify.post('/', {
    onRequest: [fastify.authenticate],
    preHandler: [requireRole(['ADMIN', 'SUPER_ADMIN'])],
    schema: { body: ProductSchema.create }
  }, async (request, reply) => {
    const product = await productService.createProduct(request.body);
    return reply.code(201).send(product);
  });

  fastify.post('/sync/nuvemshop', {
    onRequest: [fastify.authenticate],
    preHandler: [requireRole(['ADMIN', 'SUPER_ADMIN'])],
    schema: { querystring: z.object({ full: z.enum(['true', 'false']).optional() }) },
  }, async (request, reply) => {
    const { full } = request.query as { full?: 'true' | 'false' };
    const result = await nuvemshopService.syncProducts({ full: full === 'true' });
    return reply.send(result);
  });


  fastify.get('/', {
    onRequest: [fastify.authenticate],
    schema: {
      querystring: z.object({
        page: z.coerce.number().optional(),
        limit: z.coerce.number().optional(),
        search: z.string().optional(),
        category: z.string().optional(),
        is_active: z.string().optional(),
        sort: z.enum(['stock_desc', 'stock_asc']).optional(),
      }),
    },
  }, async (request, reply) => {
    const { page, limit, search, category, is_active, sort } = request.query;

    const filters: ProductListFilters = {};

    if (search !== undefined) filters.search = search;
    if (category !== undefined) filters.category = category;
    if (is_active !== undefined) filters.is_active = is_active === 'true';
    if (sort !== undefined) filters.sort = sort;

    const result = await productService.getProducts(
      clampPage(page),
      clampLimit(limit, 10),
      filters
    );

    return reply.send(result);
  });

  fastify.get('/:id', {
    onRequest: [fastify.authenticate],
    schema: { params: z.object({ id: z.string().uuid() }) },
  }, async (request, reply) => {
    const { id } = request.params;
    const product = await productService.getProductById(id);

    if (!product) return reply.code(404).send({ error: 'Product not found' });

    return reply.send(product);
  });

  fastify.get('/slug/:slug', {
    onRequest: [fastify.authenticate],
    schema: { params: z.object({ slug: z.string().min(1) }) },
  }, async (request, reply) => {
    const { slug } = request.params;
    const product = await productService.getProductBySlug(slug);

    if (!product) return reply.code(404).send({ error: 'Product not found' });

    return reply.send(product);
  });

  fastify.put('/:id', {
    onRequest: [fastify.authenticate],
    preHandler: [requireRole(['ADMIN', 'SUPER_ADMIN'])],
    schema: {
      params: z.object({ id: z.string().uuid() }),
      body: ProductSchema.update,
    },
  }, async (request, reply) => {
    const { id } = request.params;
    const product = await productService.updateProduct(id, request.body);

    if (!product) return reply.code(404).send({ error: 'Product not found' });

    return reply.send(product);
  });

  fastify.delete('/:id', {
    onRequest: [fastify.authenticate],
    preHandler: [requireRole(['ADMIN', 'SUPER_ADMIN'])],
    schema: { params: z.object({ id: z.string().uuid() }) },
  }, async (request, reply) => {
    const { id } = request.params;
    await productService.deleteProduct(id);

    return reply.code(204).send();
  });
};