export type AuthState = {
  user: { id: string; username: string };
  hasService: boolean;
  hasPiConfig: boolean;
  piConfig: { configured: boolean; baseUrl: string; model: string; apiKeyPreview: string };
};
