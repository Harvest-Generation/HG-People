'use client';

// <!-- AGENT: FRONTEND -->
import { Controller } from 'react-hook-form';
import { Event } from '@/lib/types';
import { Field, fieldErrorId, PanelHeader } from '@/components/workspace/Workspace';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Upload, Loader2, Image as ImageIcon } from 'lucide-react';
import { renderSafeMarkdown } from '@/lib/safe-markdown';
import { useEventForm, type EventFormData } from '@/hooks/events/useEventForm';
import { formatChurchRange, type EventRooms, type Room } from '@/lib/rooms/shared';

const statuses = [
  { value: 'draft', label: 'Draft', hint: 'Not visible to the public.' },
  { value: 'published', label: 'Published', hint: 'Public page is live.' },
  { value: 'closed', label: 'Closed', hint: 'Registration closed.' },
] as const;

interface EventFormProps {
  event?: Event;
  workflows?: { id: string; name: string }[];
  /** Active rooms for the onsite picker, plus any deactivated room this event still has. */
  rooms: Pick<Room, 'id' | 'name' | 'is_active'>[];
  /** The rooms the event has booked now. */
  eventRooms?: EventRooms;
}

export function EventForm({ event, workflows, rooms, eventRooms }: EventFormProps) {
  const {
    form,
    isEdit,
    isSubmitting,
    coverUrl,
    setCoverUrl,
    setCoverFile,
    qrUrl,
    handleFileSelect,
    handleNameChange,
    onSubmit,
    clashes,
  } = useEventForm(event, eventRooms);

  const { register, handleSubmit, control, watch, formState: { errors } } = form;
  const watchDescription = watch('description');
  const watchPrice = watch('price');
  const watchVenue = watch('venue_type');
  const watchWholeChurch = watch('whole_church');
  const watchRoomIds = watch('room_ids');

  const field = (name: keyof EventFormData, id: string) => ({
    id,
    'aria-invalid': !!errors[name],
    'aria-describedby': errors[name] ? fieldErrorId(id) : undefined,
  });

  return (
    <div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-5">
          <section className="workspace-panel" aria-label="Event details">
            <PanelHeader title="Event details" description="What people see on the public page." />
            <div className="workspace-panel-body space-y-5">
              <Field id="event-name" label="Event name" required error={errors.name?.message}>
                <Input {...field('name', 'event-name')} {...register('name', { onChange: handleNameChange })} placeholder="e.g. Youth Camp 2026" />
              </Field>

              <Field id="event-slug" label="Page address" required error={errors.slug?.message}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 sm:flex-nowrap">
                  <span className="text-sm text-muted-foreground">people.harvestgen.org/e/</span>
                  <Input {...field('slug', 'event-slug')} {...register('slug')} placeholder="youth-camp-2026" />
                </div>
              </Field>

              <div>
                <Tabs defaultValue="write" className="gap-1.5">
                  <div className="flex items-end justify-between gap-3">
                    <label htmlFor="event-description" className="text-sm font-medium">Description</label>
                    <TabsList>
                      <TabsTrigger value="write">Write</TabsTrigger>
                      <TabsTrigger value="preview">Preview</TabsTrigger>
                    </TabsList>
                  </div>
                  <TabsContent value="write">
                    <Textarea id="event-description" {...register('description')} className="min-h-48 resize-y" placeholder="Describe the event..." />
                  </TabsContent>
                  <TabsContent value="preview" className="min-h-48 rounded-xl bg-muted px-4 py-3">
                    {watchDescription ? (
                      <div className="hg-prose"
                        dangerouslySetInnerHTML={{
                          __html: renderSafeMarkdown(watchDescription),
                        }}
                      />
                    ) : (
                      <p className="text-muted-foreground">Nothing to preview yet.</p>
                    )}
                  </TabsContent>
                </Tabs>
                <p className="workspace-hint">You can use Markdown for headings, bold text and lists.</p>
              </div>
            </div>
          </section>

          <section className="workspace-panel" aria-label="Place and time">
            <PanelHeader title="Place and time" />
            <div className="workspace-panel-body space-y-5">
              <fieldset className="space-y-4">
                <legend className="workspace-label">Where is it? <span className="text-destructive">*</span></legend>
                <Controller
                  control={control}
                  name="venue_type"
                  render={({ field: venue }) => (
                    <RadioGroup value={venue.value ?? null} onValueChange={venue.onChange} className="sm:grid-cols-2">
                      <label className="workspace-choice">
                        <RadioGroupItem value="onsite" />
                        <span><strong>Onsite</strong><small>Books church rooms for the event&apos;s time.</small></span>
                      </label>
                      <label className="workspace-choice">
                        <RadioGroupItem value="offsite" />
                        <span><strong>Outside the church</strong><small>Enter the address. No rooms are booked.</small></span>
                      </label>
                    </RadioGroup>
                  )}
                />
                {errors.venue_type && <p role="alert" className="workspace-error">{errors.venue_type.message}</p>}

                {watchVenue === 'onsite' && (
                  <div role="group" aria-labelledby="event-rooms">
                    <p id="event-rooms" className="workspace-label">Rooms</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="workspace-choice sm:col-span-2">
                        <input type="checkbox" className="size-5 accent-primary" {...register('whole_church')} />
                        <span>Whole church <span className="text-muted-foreground">· every room</span></span>
                      </label>
                      {rooms.map((room) => (
                        <label key={room.id} className="workspace-choice">
                          <input
                            type="checkbox"
                            className="size-5 accent-primary"
                            value={room.id}
                            disabled={watchWholeChurch}
                            checked={watchWholeChurch || watchRoomIds.includes(room.id)}
                            onChange={(change) => form.setValue(
                              'room_ids',
                              change.target.checked ? [...watchRoomIds, room.id] : watchRoomIds.filter((id) => id !== room.id),
                              { shouldValidate: form.formState.isSubmitted },
                            )}
                          />
                          <span>{room.name}{!room.is_active && <small>Not bookable. Untick to move the event.</small>}</span>
                        </label>
                      ))}
                    </div>
                    {errors.room_ids && <p role="alert" className="workspace-error">{errors.room_ids.message}</p>}
                    <p className="workspace-hint">Rooms stay booked for 30 minutes after the event ends, for cleanup.</p>
                  </div>
                )}

                {watchVenue === 'offsite' && (
                  <Field id="event-location" label="Address">
                    <Input id="event-location" {...register('location')} placeholder="e.g. Camp site address or Zoom link" />
                  </Field>
                )}
              </fieldset>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="event-start" label="Start" required error={errors.start_at?.message}>
                  <Input {...field('start_at', 'event-start')} type="datetime-local" {...register('start_at')} />
                </Field>
                <Field id="event-end" label="End" required={watchVenue === 'onsite'} error={errors.end_at?.message}>
                  <Input {...field('end_at', 'event-end')} type="datetime-local" {...register('end_at')} />
                </Field>
              </div>

              {clashes.length > 0 && (
                <div role="alert" className="rounded-xl bg-[var(--attention-bg)] p-4 text-sm text-[var(--attention)]">
                  <p className="font-semibold">These rooms are already booked:</p>
                  <ul className="mt-1 list-disc pl-5">
                    {clashes.map((clash) => (
                      <li key={`${clash.booking_id}-${clash.room_id}`}>
                        {clash.room_name}: {formatChurchRange(clash.start_at, clash.end_at)}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2">Pick other rooms or another time, or move the other booking on the <a href="/bookings" className="font-medium underline">Rooms</a> page first.</p>
                </div>
              )}
            </div>
          </section>

          {watchPrice > 0 && (
            <section className="workspace-panel hg-rise" aria-label="Payment details">
              <PanelHeader title="Payment details" description="You check each payment by hand. People see this QR code or link and upload proof, then you approve them under Registrations." />
              <div className="workspace-panel-body grid gap-5 sm:grid-cols-[12rem_minmax(0,1fr)]">
                <div>
                  <p className="workspace-label">Payment QR code</p>
                  <label className="workspace-upload aspect-square">
                    {qrUrl ? (
                      <img src={qrUrl} alt="Payment QR code" className="size-full object-contain p-2" />
                    ) : (
                      <>
                        <Upload size={22} aria-hidden="true" />
                        <span>Upload DuitNow or TNG QR</span>
                      </>
                    )}
                    <input type="file" accept="image/*" className="sr-only" aria-label={qrUrl ? 'Replace payment QR code' : 'Upload payment QR code'} onChange={(e) => handleFileSelect(e, 'qr')} />
                  </label>
                  {qrUrl && <p className="workspace-hint">Select the code to replace it.</p>}
                </div>
                <div className="space-y-5">
                  <Field id="event-payment-link" label="Payment link (optional)" error={errors.payment_link?.message}>
                    <Input {...field('payment_link', 'event-payment-link')} {...register('payment_link')} placeholder="https://..." />
                  </Field>
                  <Field id="event-payment-instructions" label="Instructions">
                    <Textarea id="event-payment-instructions" {...register('payment_instructions')} className="min-h-24" placeholder="e.g. Please use your full name as the payment reference." />
                  </Field>
                </div>
              </div>
            </section>
          )}
        </div>

        <div className="min-w-0 space-y-5">
          <section className="workspace-panel" aria-label="Status">
            <PanelHeader title="Status" />
            <div className="workspace-panel-body">
              <Controller
                control={control}
                name="status"
                render={({ field: status }) => (
                  <RadioGroup value={status.value} onValueChange={status.onChange} aria-label="Status">
                    {statuses.map(({ value, label, hint }) => (
                      <label key={value} className="workspace-choice">
                        <RadioGroupItem value={value} />
                        <span><strong>{label}</strong><small>{hint}</small></span>
                      </label>
                    ))}
                  </RadioGroup>
                )}
              />
            </div>
          </section>

          <section className="workspace-panel" aria-label="Cover image">
            <PanelHeader title="Cover image" description="Best at 1200 × 630 px. Up to 5 MB." />
            <div className="workspace-panel-body">
              <label className="workspace-upload aspect-[1200/630]">
                {coverUrl ? (
                  <img src={coverUrl} alt="Cover preview" className="size-full object-cover" />
                ) : (
                  <>
                    <ImageIcon size={24} aria-hidden="true" />
                    <span>Choose an image</span>
                  </>
                )}
                <input id="cover-upload" type="file" accept="image/*" className="sr-only" aria-label={coverUrl ? 'Replace cover image' : 'Upload cover image'} onChange={(e) => handleFileSelect(e, 'cover')} />
              </label>
              {coverUrl && (
                <div className="mt-3 flex gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => document.getElementById('cover-upload')?.click()}>Replace</Button>
                  <Button type="button" variant="destructive" size="sm" onClick={() => { setCoverFile(null); setCoverUrl(null); }}>Remove</Button>
                </div>
              )}
            </div>
          </section>

          <section className="workspace-panel" aria-label="Capacity and price">
            <PanelHeader title="Capacity and price" />
            <div className="workspace-panel-body space-y-5">
              <Field id="event-capacity" label="Capacity" error={errors.capacity?.message}>
                <Input {...field('capacity', 'event-capacity')} type="number" inputMode="numeric" {...register('capacity', { setValueAs: (value) => (value === '' || value === null ? null : Number(value)) })} placeholder="Leave blank for unlimited" />
              </Field>
              <Field id="event-price" label="Price (MYR)" hint="Set to 0 for a free event." error={errors.price?.message}>
                <Input {...field('price', 'event-price')} type="number" inputMode="decimal" step="0.01" {...register('price', { valueAsNumber: true })} />
              </Field>
            </div>
          </section>

          <section className="workspace-panel" aria-label="Follow-up">
            <PanelHeader title="Follow-up" />
            <div className="workspace-panel-body">
              <Field id="event-workflow" label="Add to workflow" hint="Everyone who registers joins the first step of this workflow.">
                <Controller
                  control={control}
                  name="target_workflow_id"
                  render={({ field: workflow }) => (
                    <Select
                      value={workflow.value || 'none'}
                      onValueChange={(value) =>
                        workflow.onChange(value === 'none' ? null : value)
                      }
                    >
                      <SelectTrigger id="event-workflow" className="w-full">
                        <SelectValue placeholder="No workflow" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No workflow</SelectItem>
                        {workflows === undefined && (
                          <SelectItem value="no-workflows" disabled>
                            No workflows available
                          </SelectItem>
                        )}
                        {workflows?.map((w) => (
                          <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
            </div>
          </section>
        </div>
      </div>

      <div className="workspace-savebar hg-chrome">
        <Button variant="ghost" type="button" onClick={() => window.history.back()} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button variant="outline" type="button" onClick={handleSubmit((data) => onSubmit(data, false))} disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="animate-spin" />}
          {isEdit ? 'Save changes' : 'Save draft'}
        </Button>
        {watch('status') !== 'published' && (
          <Button type="button" onClick={handleSubmit((data) => onSubmit(data, true))} disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" />}
            Save & publish
          </Button>
        )}
      </div>
    </div>
  );
}
