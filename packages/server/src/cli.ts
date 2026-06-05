import { SERVER_PORT } from './config.js';

const args = process.argv.slice(2);
let port = SERVER_PORT;
let shouldOpen = true;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--port' && args[i + 1]) {
    port = parseInt(args[i + 1]);
    i++;
  } else if (args[i] === '--no-open') {
    shouldOpen = false;
  } else if (args[i] === '--help' || args[i] === '-h') {
    console.log(`
Usage: context-monitor [options]

Options:
  --port <number>  指定端口号 (默认: ${SERVER_PORT})
  --no-open        启动后不自动打开浏览器
  -h, --help       显示帮助信息
`);
    process.exit(0);
  }
}

process.env.PORT = String(port);

const { default: open } = await import('open');

await import('./index.js');

if (shouldOpen) {
  setTimeout(() => {
    open(`http://localhost:${port}`);
  }, 500);
}
