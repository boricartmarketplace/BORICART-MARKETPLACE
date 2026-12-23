import express from 'express';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { injectProductMeta } from './src/utils/seoMetaInjector';
import { createBoricartApp } from './server/createApp';
import { sanitizePublicProduct } from './server/pricing';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const { app, findProductBySlugOrId } = createBoricartApp();

  if (process.env.NODE_ENV === 'production') {
    app.get(['/admin', '/admin/*', '/admin-login', '/admin-dashboard'], (_req, res) => {
      res.sendFile(path.resolve('dist/index.html'));
    });

    app.use(express.static(path.resolve('dist')));

    // Intercept product routes in production for OpenGraph previews (sanitized public fields only)
    app.get(['/product/:slug', '/products/:slug', '/p/:slug'], (req, res) => {
      try {
        const slug = req.params.slug;
        const indexPath = path.resolve('dist/index.html');
        const template = fs.readFileSync(indexPath, 'utf-8');

        let prod = findProductBySlugOrId(slug);
        if (!prod) {
          const formattedName = slug
            .split('-')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
          prod = {
            name: formattedName,
            slug,
            mainImage: 'https://www.boricart.com.ng/assets/aistudio/image_11326346.png',
            shortDescription: `Order ${formattedName} online at Boricart Nigeria. Up to 35% discount, Pay on Delivery, and express nationwide shipping.`,
            regularPrice: 4500,
          } as any;
        }

        const host =
          (req.headers['x-forwarded-host'] as string) ||
          req.headers.host ||
          'www.boricart.com.ng';
        const rendered = injectProductMeta(
          template,
          sanitizePublicProduct(prod!),
          host,
          req.originalUrl
        );
        res.status(200).set({ 'Content-Type': 'text/html' }).send(rendered);
      } catch {
        res.sendFile(path.resolve('dist/index.html'));
      }
    });

    app.get('*', (_req, res) => {
      res.sendFile(path.resolve('dist/index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });

    // Product routes with OpenGraph injection in dev (sanitized public fields only)
    app.get(['/product/:slug', '/products/:slug', '/p/:slug'], async (req, res, next) => {
      try {
        const slug = req.params.slug;
        const indexPath = path.resolve('index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);

        let prod = findProductBySlugOrId(slug);
        if (!prod) {
          const formattedName = slug
            .split('-')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
          prod = {
            name: formattedName,
            slug,
            mainImage: 'https://www.boricart.com.ng/assets/aistudio/image_11326346.png',
            shortDescription: `Order ${formattedName} online at Boricart Nigeria. Up to 35% discount, Pay on Delivery, and express nationwide shipping.`,
            regularPrice: 4500,
          } as any;
        }

        const host =
          (req.headers['x-forwarded-host'] as string) ||
          req.headers.host ||
          'www.boricart.com.ng';
        template = injectProductMeta(
          template,
          sanitizePublicProduct(prod!),
          host,
          req.originalUrl
        );
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });

    app.use(vite.middlewares);

    // Fallback for any client SPA routes in development
    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api') || req.originalUrl.startsWith('/uploads')) {
        return next();
      }
      try {
        const url = req.originalUrl;
        const indexPath = path.resolve('index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Boricart full-stack server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
