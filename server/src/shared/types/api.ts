export type ApiErrorCode =
  'VALIDATION_ERROR' | 'NOT_FOUND' | 'INTERNAL_SERVER_ERROR' | 'BAD_REQUEST';

export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode;
    message: string;
    requestId: string;
    details: unknown[];
  };
}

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
