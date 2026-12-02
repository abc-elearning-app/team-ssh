// pm2 start ecosystem.config.cjs
// Cấu hình đọc từ file .env (xem .env.example).
module.exports = {
  apps: [
    {
      name: 'team-ssh',
      script: 'src/index.js',
      cwd: __dirname,
      node_args: '--env-file=.env',
      autorestart: true,
      max_restarts: 10,
    },
  ],
};
