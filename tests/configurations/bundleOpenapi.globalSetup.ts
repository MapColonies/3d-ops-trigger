import { execSync } from 'node:child_process';

export default function bundleOpenapi(): void {
  execSync('npm run bundle:openapi', { stdio: 'pipe' });
}
