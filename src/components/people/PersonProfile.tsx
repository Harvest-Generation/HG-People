'use client';

import {
  PersonWithRelations,
  Note,
  PersonEvent,
  WorkflowCardWithRelations,
} from '@/lib/types';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAdminPermissions } from '@/components/layout/AdminPermissions';

import { usePersonProfile } from '@/hooks/usePersonProfile';
import { ProfileOverviewTab } from './profile/ProfileOverviewTab';
import { ProfileNotesTab } from './profile/ProfileNotesTab';
import { ProfileActivityTab } from './profile/ProfileActivityTab';
import { ProfileAdminTab } from './profile/ProfileAdminTab';

interface PersonProfileProps {
  person: PersonWithRelations;
  notes: Note[];
  events: PersonEvent[];
  workflowCards: WorkflowCardWithRelations[];
}

export function PersonProfile({ person, notes, events, workflowCards }: PersonProfileProps) {
  const { canManage } = useAdminPermissions();
  const {
    currentTab,
    handleTabChange,
    pathname,
    isAddingNote,
    setIsAddingNote,
    noteContent,
    setNoteContent,
    noteCategory,
    setNoteCategory,
    isSubmittingNote,
    isDeleting,
    handleSaveNote,
    handleDeleteNote,
    handleDeletePerson,
  } = usePersonProfile(person.id);

  return (
    <Tabs value={currentTab} onValueChange={handleTabChange} className="mt-6 w-full">
      <TabsList className="mb-4 max-w-full justify-start overflow-x-auto rounded-full [scrollbar-width:none]">
        <TabsTrigger value="overview" className="min-h-9 flex-none rounded-full px-3 any-pointer-coarse:min-h-11 sm:px-4">
          Overview
        </TabsTrigger>
        <TabsTrigger value="notes" className="min-h-9 flex-none rounded-full px-3 any-pointer-coarse:min-h-11 sm:px-4">
          Notes <span className="ml-1.5 text-xs text-muted-foreground">{notes.length}</span>
        </TabsTrigger>
        <TabsTrigger value="activity" className="min-h-9 flex-none rounded-full px-3 any-pointer-coarse:min-h-11 sm:px-4">
          Activity <span className="ml-1.5 text-xs text-muted-foreground">{events.length}</span>
        </TabsTrigger>
        {canManage && (
          <TabsTrigger value="admin" className="min-h-9 flex-none rounded-full px-3 any-pointer-coarse:min-h-11 sm:px-4">
            Admin
          </TabsTrigger>
        )}
      </TabsList>

      <ProfileOverviewTab
        person={person}
        workflowCards={workflowCards}
        canManage={canManage}
        pathname={pathname}
      />

      <ProfileNotesTab
        person={person}
        notes={notes}
        canManage={canManage}
        isAddingNote={isAddingNote}
        setIsAddingNote={setIsAddingNote}
        noteContent={noteContent}
        setNoteContent={setNoteContent}
        noteCategory={noteCategory}
        setNoteCategory={setNoteCategory}
        isSubmittingNote={isSubmittingNote}
        handleSaveNote={handleSaveNote}
        handleDeleteNote={handleDeleteNote}
      />

      <ProfileActivityTab events={events} />

      <ProfileAdminTab
        person={person}
        handleDeletePerson={handleDeletePerson}
        isDeleting={isDeleting}
        canManage={canManage}
      />
    </Tabs>
  );
}
