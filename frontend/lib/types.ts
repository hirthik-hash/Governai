// Shapes of the backend's JSON responses (backend/api/schemas.py). Kept by hand
// and deliberately small: add a type here when a screen first needs it.

export interface HealthResponse {
  status: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

export interface CurrentUser {
  user_id: string;
  name: string;
  department: string;
  role: string;
  clearance_level: number;
  api_role: string;
}