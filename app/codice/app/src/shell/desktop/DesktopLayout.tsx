// Disposición de escritorio.
import { NoteView } from '../views/NoteView.tsx';
import { Ribbon } from './Ribbon.tsx';
import { LeftSidebar } from './LeftSidebar.tsx';
import { RightSidebar } from './RightSidebar.tsx';
import { TabBar } from './TabBar.tsx';
import { ViewHeader } from './ViewHeader.tsx';
import { StatusBar } from './StatusBar.tsx';

export function DesktopLayout() {
  return (
    <div className="desktop">
      <Ribbon />
      <LeftSidebar />
      <main className="main-area">
        <TabBar />
        <ViewHeader />
        <NoteView />
        <StatusBar />
      </main>
      <RightSidebar />
    </div>
  );
}
