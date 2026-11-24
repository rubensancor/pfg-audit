import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { crearAlmacen } from './almacen.ts';
import type { Config } from './config.ts';
import { MemoriaSinTexto, extraer } from './extraccion.ts';

function crearApp(config: Config) {
  const almacen = crearAlmacen(config.carpetaDatos);
  const app = new Hono();
  const noEncontrada = { error: 'No existe esa memoria.' };

  app.post('/api/memorias', async (c) => {
    const pdf = new Uint8Array(await c.req.arrayBuffer());
    const nombre = decodeURIComponent(c.req.header('X-Nombre-Archivo') ?? 'memoria.pdf');
    let extraccion;
    try {
      extraccion = await extraer(pdf);
    } catch (e) {
      if (e instanceof MemoriaSinTexto) return c.json({ error: e.message }, 422);
      return c.json({ error: 'El archivo no es un PDF válido.' }, 400);
    }
    return c.json(await almacen.guardar(nombre, pdf, extraccion), 201);
  });

  app.get('/api/memorias', async (c) => c.json(await almacen.listar()));

  app.get('/api/memorias/:id', async (c) => {
    const memoria = await almacen.obtener(c.req.param('id'));
    return memoria ? c.json(memoria) : c.json(noEncontrada, 404);
  });

  app.delete('/api/memorias/:id', async (c) =>
    (await almacen.borrar(c.req.param('id'))) ? c.body(null, 204) : c.json(noEncontrada, 404),
  );

  app.get('/api/memorias/:id/pdf', async (c) => {
    const pdf = await almacen.pdf(c.req.param('id'));
    return pdf ? c.body(new Uint8Array(pdf), 200, { 'Content-Type': 'application/pdf' }) : c.json(noEncontrada, 404);
  });

  // The built reader (npm start runs vite build first).
  app.use('*', serveStatic({ root: 'dist' }));
  return app;
}

// Listens only on the local machine: memorias contain personal data.
export function arrancar(config: Config, puerto: number) {
  return serve({ fetch: crearApp(config).fetch, port: puerto, hostname: '127.0.0.1' });
}
