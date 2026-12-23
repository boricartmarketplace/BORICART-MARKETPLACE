import { createBoricartApp } from '../../../server/createApp';

const { app } = createBoricartApp();

export const config = {
  api: {
    bodyParser: false,
  },
};

export default function handler(req: any, res: any) {
  return app(req, res);
}
