import 'dotenv/config';

function required(name, value) {
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

export function loadConfig(env = process.env, { requireJwt = true } = {}) {
  const isTest = env.NODE_ENV === 'test';
  const jwtSecret = requireJwt ? required('JWT_SECRET', env.JWT_SECRET) : env.JWT_SECRET || '';
  if (requireJwt && jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters');
  }

  return {
    env: env.NODE_ENV || 'development',
    isTest,
    port: Number(env.PORT) || 4000,
    db: {
      ...(env.DATABASE_URL
        ? { uri: env.DATABASE_URL }
        : {
            host: env.DB_HOST || '127.0.0.1',
            port: Number(env.DB_PORT) || 3306,
            user: required('DB_USER', env.DB_USER),
            password: env.DB_PASSWORD || '',
            database: required('DB_NAME', env.DB_NAME),
          }),
      // Managed MySQL hosts usually require TLS: DB_SSL=1.
      // Some providers (e.g. Aiven) also need their CA certificate: DB_SSL_CA (PEM text, \n allowed).
      ...(env.DB_SSL === '1'
        ? { ssl: { rejectUnauthorized: true, ...(env.DB_SSL_CA ? { ca: env.DB_SSL_CA.replace(/\\n/g, '\n') } : {}) } }
        : {}),
      // Local development only (plain-TCP caching_sha2 login): DB_ALLOW_PUBLIC_KEY=1.
      ...(env.DB_ALLOW_PUBLIC_KEY === '1' ? { allowPublicKeyRetrieval: true } : {}),
    },
    jwtSecret,
    jwtExpiresIn: env.JWT_EXPIRES_IN || '7d',
    bcryptRounds: Number(env.BCRYPT_ROUNDS) || (isTest ? 4 : 12),
    corsOrigins: (env.CORS_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    rateLimitDisabled: isTest || env.RATE_LIMIT_DISABLED === '1',
  };
}
