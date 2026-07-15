import type { CallSession } from './types';
import type { ReactNode } from 'react';

export type CallRoomProps = {
  session: CallSession;
  onEnd: () => void;
  avatar?: ReactNode;
};
