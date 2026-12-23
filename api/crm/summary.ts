import { createBoricartApp } from '../../server/createApp';

const { app } = createBoricartApp();

export default function handler(req: any, res: any) {
  return app(req, res);
}
