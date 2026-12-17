import { handleServerlessRequest } from '../apps/server/src/serverless.js';

export default {
  fetch(request: Request): Promise<Response> {
    return handleServerlessRequest(request);
  },
};
