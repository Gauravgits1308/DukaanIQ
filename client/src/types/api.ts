export type DatabaseStatus =
  'not_configured' | 'disconnected' | 'connecting' | 'connected' | 'disconnecting';

export interface HealthResponse {
  status: 'ok';
  service: string;
  version: string;
  environment: 'development' | 'test' | 'production';
  timestamp: string;
  uptimeSeconds: number;
  requestId: string;
  database: {
    status: DatabaseStatus;
  };
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId: string;
    details: unknown[];
  };
}
