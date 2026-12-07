'use client';

import { PersonWithRelations, Tag, FieldDefinition, Household } from '@/lib/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Check, ChevronsUpDown, X, Upload, Loader2, Camera } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Controller } from 'react-hook-form';
import { usePersonForm } from '@/hooks/people/usePersonForm';

interface PersonFormProps {
  person?: PersonWithRelations;
  tags: Tag[];
  fieldDefinitions: FieldDefinition[];
  households: Household[];
}

export function PersonForm({ person, tags, fieldDefinitions, households }: PersonFormProps) {
  const {
    form,
    isEdit,
    isSubmitting,
    selectedTags,
    toggleTag,
    customFields,
    handleCustomFieldChange,
    householdName,
    setHouseholdName,
    isCreatingHousehold,
    setIsCreatingHousehold,
    householdSearchOpen,
    setHouseholdSearchOpen,
    photoUrl,
    setPhotoUrl,
    setPhotoFile,
    setPhotoRemoved,
    handlePhotoSelect,
    onSubmit,
  } = usePersonForm(person, fieldDefinitions);

  const { register, handleSubmit, formState: { errors }, watch, control, setValue } = form;
  const maritalStatus = watch('marital_status');
  const selectedHouseholdId = watch('household_id');

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5 [&_[data-slot=input]]:h-11 [&_[data-slot=input]]:rounded-xl [&_[data-slot=select-trigger]]:h-11 [&_[data-slot=select-trigger]]:rounded-xl">
      <Card className="rounded-xl border bg-card shadow-none">
        <CardHeader className="border-b border-slate-100">
          <CardTitle className="text-lg font-bold text-slate-950">Basic information</CardTitle>
          <CardDescription>Essential details about this person.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 pt-6">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            <div className="flex shrink-0 flex-col items-start gap-2">
              <div className="relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-xl border bg-accent">
                {photoUrl ? (
                  <img src={photoUrl} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <Camera className="h-8 w-8 text-muted-foreground/50" />
                )}
              </div>
              <label className="workspace-button cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
                <Upload size={16} aria-hidden="true" />
                {photoUrl ? 'Change photo' : 'Upload photo'}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={handlePhotoSelect} />
              </label>
              {photoUrl && (
                <button type="button" onClick={() => { setPhotoFile(null); setPhotoUrl(null); setPhotoRemoved(true); }} className="min-h-11 rounded-md px-2 text-sm text-destructive hover:underline">
                  Remove photo
                </button>
              )}
            </div>
            
            <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="person-first-name" className="text-sm font-medium mb-1 block">First Name <span className="text-red-500">*</span></label>
                <Input id="person-first-name" autoComplete="given-name" aria-invalid={!!errors.first_name} aria-describedby={errors.first_name ? 'person-first-name-error' : undefined} {...register('first_name')} className="rounded-xl" />
                {errors.first_name && <p id="person-first-name-error" role="alert" className="text-xs text-destructive mt-1">{errors.first_name.message as string}</p>}
              </div>
              <div>
                <label htmlFor="person-last-name" className="text-sm font-medium mb-1 block">Last Name <span className="text-red-500">*</span></label>
                <Input id="person-last-name" autoComplete="family-name" aria-invalid={!!errors.last_name} aria-describedby={errors.last_name ? 'person-last-name-error' : undefined} {...register('last_name')} className="rounded-xl" />
                {errors.last_name && <p id="person-last-name-error" role="alert" className="text-xs text-destructive mt-1">{errors.last_name.message as string}</p>}
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="person-email" className="text-sm font-medium mb-1 block">Email</label>
              <Input id="person-email" type="email" autoComplete="email" aria-invalid={!!errors.email} aria-describedby={errors.email ? 'person-email-error' : undefined} {...register('email')} className="rounded-xl" />
              {errors.email && <p id="person-email-error" role="alert" className="text-xs text-destructive mt-1">{errors.email.message as string}</p>}
            </div>
            <div>
              <label htmlFor="person-phone" className="text-sm font-medium mb-1 block">Phone</label>
              <Input id="person-phone" type="tel" autoComplete="tel" {...register('phone')} className="rounded-xl" />
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">Gender</label>
              <Controller
                control={control}
                name="gender"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="rounded-xl"><SelectValue placeholder="Select gender" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="male">Male</SelectItem>
                      <SelectItem value="female">Female</SelectItem>
                      <SelectItem value="other">Other</SelectItem>
                      <SelectItem value="prefer_not_to_say">Prefer not to say</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div>
              <label htmlFor="person-status" className="text-sm font-medium mb-1 block">Status <span className="text-red-500">*</span></label>
              <Controller
                control={control}
                name="status"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="person-status" className="rounded-xl"><SelectValue placeholder="Select status" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="visitor">Visitor</SelectItem>
                      <SelectItem value="active">Active Member</SelectItem>
                      <SelectItem value="child">Child</SelectItem>
                      <SelectItem value="inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.status && <p className="text-xs text-destructive mt-1">{errors.status.message as string}</p>}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-xl border bg-card shadow-none">
        <CardHeader className="border-b border-slate-100">
          <CardTitle className="text-lg font-bold text-slate-950">Additional details</CardTitle>
          <CardDescription>Information that helps teams understand and serve this person well.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
          <div>
            <label className="text-sm font-medium mb-1 block">Birthdate</label>
            <Input type="date" {...register('birthdate')} className="rounded-xl" />
          </div>
          <div>
            <label htmlFor="person-campus" className="text-sm font-medium mb-1 block">Campus</label>
            <Input id="person-campus" {...register('campus')} className="rounded-xl" />
          </div>
          <div>
            <label className="text-sm font-medium mb-1 block">Marital Status</label>
            <Controller
              control={control}
              name="marital_status"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="rounded-xl"><SelectValue placeholder="Select status" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="single">Single</SelectItem>
                    <SelectItem value="married">Married</SelectItem>
                    <SelectItem value="divorced">Divorced</SelectItem>
                    <SelectItem value="widowed">Widowed</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          {maritalStatus === 'married' && (
            <div>
              <label className="text-sm font-medium mb-1 block">Anniversary</label>
              <Input type="date" {...register('anniversary')} className="rounded-xl" />
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="h-fit rounded-xl border bg-card shadow-none">
          <CardHeader className="border-b border-slate-100">
            <CardTitle className="text-lg font-bold text-slate-950">Household & tags</CardTitle>
            <CardDescription>Connect this person to their family and ministry context.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6 pt-6">
            <div>
              <label className="text-sm font-medium mb-1 block">Household</label>
              <Popover open={householdSearchOpen} onOpenChange={setHouseholdSearchOpen}>
                <PopoverTrigger className="inline-flex items-center whitespace-nowrap text-sm font-medium h-9 px-4 py-2 border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground w-full justify-between rounded-xl">
                  {householdName ? `New: ${householdName}` : selectedHouseholdId ? households.find(h => h.id === selectedHouseholdId)?.name : 'Select household...'}
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </PopoverTrigger>
                <PopoverContent className="w-[min(300px,calc(100vw-2rem))] p-0" align="start">
                  <Command>
                    <CommandInput placeholder="Search households..." />
                    <CommandList>
                      <CommandEmpty>
                        {!isCreatingHousehold ? (
                          <div className="p-4 text-center">
                            <p className="text-sm text-muted-foreground mb-3">No household found.</p>
                            <Button size="sm" variant="outline" onClick={() => setIsCreatingHousehold(true)}>Create new household</Button>
                          </div>
                        ) : (
                          <div className="p-4 space-y-3">
                            <Input placeholder="Enter household name..." value={householdName} onChange={e => setHouseholdName(e.target.value)} />
                            <div className="flex gap-2">
                              <Button size="sm" onClick={() => { setValue('household_id', null); setHouseholdSearchOpen(false); setIsCreatingHousehold(false); }} className="w-full">Create & Select</Button>
                              <Button size="sm" variant="ghost" onClick={() => setIsCreatingHousehold(false)}>Cancel</Button>
                            </div>
                          </div>
                        )}
                      </CommandEmpty>
                      <CommandGroup>
                        {households.map(h => (
                          <CommandItem key={h.id} value={h.name} onSelect={() => { setValue('household_id', h.id); setHouseholdName(''); setHouseholdSearchOpen(false); }}>
                            <Check className={cn("mr-2 h-4 w-4", selectedHouseholdId === h.id ? "opacity-100" : "opacity-0")} />
                            {h.name}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            <div>
              <label className="text-sm font-medium mb-1 block">Tags</label>
              <Popover>
                <PopoverTrigger className="inline-flex items-center whitespace-nowrap text-sm font-medium h-9 px-4 py-2 border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground w-full justify-between rounded-xl">
                  Select tags... <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </PopoverTrigger>
                <PopoverContent className="w-[min(300px,calc(100vw-2rem))] p-0" align="start">
                  <Command>
                    <CommandInput placeholder="Search tags..." />
                    <CommandList>
                      <CommandEmpty>No tags found.</CommandEmpty>
                      <CommandGroup>
                        {tags.map(tag => (
                          <CommandItem key={tag.id} value={tag.name} onSelect={() => toggleTag(tag.id)}>
                            <div className={cn("mr-2 flex h-4 w-4 items-center justify-center rounded-sm border border-primary", selectedTags.includes(tag.id) ? "bg-primary text-primary-foreground" : "opacity-50 [&_svg]:invisible")}>
                              <Check className="h-4 w-4" />
                            </div>
                            <div className="w-2 h-2 rounded-full mr-2" style={{ backgroundColor: tag.color }} />
                            {tag.name}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
              <div className="flex flex-wrap gap-2 mt-3">
                {selectedTags.map(tagId => {
                  const tag = tags.find(t => t.id === tagId);
                  if (!tag) return null;
                  return (
                    <Badge key={tag.id} style={{ backgroundColor: tag.color + '20', color: tag.color, borderColor: tag.color + '40' }} className="border shadow-none py-1 gap-1">
                      {tag.name}
                      <X className="h-3 w-3 cursor-pointer opacity-70 hover:opacity-100" onClick={() => toggleTag(tag.id)} />
                    </Badge>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>

        {fieldDefinitions.length > 0 && (
          <Card className="h-fit rounded-xl border bg-card shadow-none">
            <CardHeader className="border-b border-slate-100">
              <CardTitle className="text-lg font-bold text-slate-950">Custom fields</CardTitle>
              <CardDescription>Church-specific information configured by your administrators.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5 pt-6">
              {fieldDefinitions.map(def => {
                const valObj = customFields.find(f => f.field_definition_id === def.id);
                const value = valObj?.value || '';
                
                return (
                  <div key={def.id}>
                    <label className="text-sm font-medium mb-1 block">
                      {def.name} {def.is_required && <span className="text-red-500">*</span>}
                    </label>
                    {def.field_type === 'boolean' ? (
                      <Switch 
                        checked={value === 'true'} 
                        onCheckedChange={(c) => handleCustomFieldChange(def.id, c ? 'true' : 'false')} 
                      />
                    ) : def.field_type === 'select' ? (
                      <Select value={value} onValueChange={(v) => handleCustomFieldChange(def.id, v || '')}>
                        <SelectTrigger className="rounded-xl"><SelectValue placeholder="Select option" /></SelectTrigger>
                        <SelectContent>
                          {def.options?.map(opt => (
                            <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : def.field_type === 'date' ? (
                      <Input type="date" value={value} onChange={e => handleCustomFieldChange(def.id, e.target.value)} className="rounded-xl" />
                    ) : def.field_type === 'number' ? (
                      <Input type="number" value={value} onChange={e => handleCustomFieldChange(def.id, e.target.value)} className="rounded-xl" />
                    ) : (
                      <Input type="text" value={value} onChange={e => handleCustomFieldChange(def.id, e.target.value)} className="rounded-xl" />
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}
      </div>

      <div className="sticky bottom-[calc(4.375rem+env(safe-area-inset-bottom))] z-20 md:bottom-3 flex flex-col-reverse justify-end gap-3 rounded-2xl border border-slate-200 bg-white/92 p-3 shadow-[0_20px_55px_-30px_rgba(15,23,42,0.45)] backdrop-blur-xl sm:flex-row">
        <Button variant="outline" type="button" onClick={() => window.history.back()} disabled={isSubmitting} className="h-10 rounded-xl px-5">
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting} aria-busy={isSubmitting} className="h-10 rounded-xl bg-emerald-700 px-8 font-bold shadow-sm hover:bg-emerald-800">
          {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {isEdit ? 'Save Changes' : 'Create Person'}
        </Button>
      </div>
    </form>
  );
}
