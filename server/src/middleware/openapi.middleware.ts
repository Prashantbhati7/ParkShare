import { Request, Response } from 'express';
import { readFileSync } from 'fs';
import { join } from 'path';

let cachedSpec: string | null = null;

export function openApiMiddleware(_req: Request, res: Response) {
  if (_req.path === '/openapi.json' || _req.path === '/openapi.yaml') {
    if (!cachedSpec) {
      try {
        cachedSpec = readFileSync(join(process.cwd(), 'openapi.json'), 'utf-8');
      } catch {
        return res.status(404).json({ error: 'OpenAPI spec not generated. Run `pnpm openapi:gen`' });
      }
    }
    res.setHeader('Content-Type', _req.path.endsWith('.yaml') ? 'application/yaml' : 'application/json');
    return res.send(cachedSpec);
  }

  const html = `
<!DOCTYPE html>
<html>
<head>
  <title>ParkShare API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    SwaggerUIBundle({
      url: '/docs/openapi.json',
      dom_id: '#swagger-ui',
      presets: [SwaggerUIBundle.presets.apis],
      layout: 'BaseLayout',
    });
  </script>
</body>
</html>
  `;
  res.setHeader('Content-Type', 'text/html');
  res.send(html);
}