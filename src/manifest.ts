import type { PluginManifest } from '@sidelineos/plugin-sdk';
import rawManifest from '../plugin.json';

export const manifest: PluginManifest = {
  ...(rawManifest as unknown as PluginManifest),
  kurzbeschreibung: rawManifest.description,
};

export default manifest;
