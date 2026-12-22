// Compatibility for the old setup command. Migrations now own the cast.
// Running this command can only verify the seed, never repair a missing identity.
import { probeCoreIdentity } from '../probes/coreCharacterIdentityProbe.mjs';

try {
	const result = await probeCoreIdentity(process.env, fetch);
	console.log('Core characters verified. Seeding is handled by migrations.', result);
} catch {
	console.error('Core cast verification failed. Check configuration and apply the identity migration.');
	process.exitCode = 1;
}
