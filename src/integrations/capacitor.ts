import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface SharedUrlEvent {
  url?: string;
}

interface IncomingSharePlugin {
  getPendingShare(): Promise<SharedUrlEvent>;
  addListener(eventName: 'shareReceived', listener: (event: SharedUrlEvent) => void): Promise<PluginListenerHandle>;
  openExternalUrl(options: { url: string }): Promise<void>;
}

export const IncomingShare = registerPlugin<IncomingSharePlugin>('IncomingShare');
