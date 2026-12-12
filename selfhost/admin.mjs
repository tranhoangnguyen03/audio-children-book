import { resolve } from 'node:path';
import { openStore, root } from './storage.mjs';
import { adminOverview, createInvite, createPasswordReset, ensureFounderAdmin, findUserByIdentifier, revokeInvite, toggleUserDisabled } from '../dist/selfhost/auth.mjs';

const store = openStore(process.env.STUDIO_DATA_DIR || resolve(root, 'data'));
const env = { ...process.env, ...store };
if (process.env.STUDIO_PASSWORD) await ensureFounderAdmin(env, process.env.STUDIO_PASSWORD);

try {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'invite') {
    const maxUses = args[0] && /^\d+$/.test(args[0]) ? Number(args[0]) : 1;
    const note = args[0] && /^\d+$/.test(args[0]) ? args.slice(1).join(' ') : args.join(' ');
    console.log(JSON.stringify(await createInvite(env, 'admin', { maxUses, note }), null, 2));
  } else if (command === 'revoke-invite' && args[0]) {
    console.log(JSON.stringify(await revokeInvite(env, args[0]), null, 2));
  } else if (command === 'users' || command === 'usage') {
    console.log(JSON.stringify(await adminOverview(env), null, 2));
  } else if (command === 'toggle' && args[0]) {
    const user = await findUserByIdentifier(env, args[0]);
    if (!user) throw Error('User not found: ' + args[0]);
    console.log(JSON.stringify(await toggleUserDisabled(env, user.id), null, 2));
  } else if (command === 'reset-link' && args[0]) {
    const user = await findUserByIdentifier(env, args[0]);
    if (!user) throw Error('User not found: ' + args[0]);
    console.log(JSON.stringify(await createPasswordReset(env, user.id), null, 2));
  } else {
    throw Error('Usage: admin.mjs <invite [maxUses] [note] | revoke-invite <code> | users | usage | toggle <user> | reset-link <user>>');
  }
} finally {
  store.close();
}
