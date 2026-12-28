import React from 'react';
import { Heart } from 'lucide-react';
import { listingsService, type ListingState } from '../../services/listingsService';
import { useSaved } from '../../lib/useSaved';
import { HomeCard } from '../../ui/homes';
import { Box, Btn, Grid, Head, HomeLine, Loaded, Loading, Note, Page, Stack, StateView, useLoad } from '../../ui/kit';

export const SavedPage: React.FC = () => {
  const saved = useSaved();
  const homes = useLoad(() => listingsService.getListings(), []);
  const missing = saved.loaded && homes.data ? saved.ids.filter((id) => !homes.data?.some((h) => h.id === id)) : [];
  const gone = useLoad(async (): Promise<Array<ListingState & { id: string }>> => Promise.all(missing.map(async (id) => ({ id, ...(await listingsService.stateOf(id)) }))), [missing.join()]);
  if (!saved.loaded) return <Loading />;
  if (!saved.ids.length && !saved.error) return <StateView tone="l" icon={Heart} title="You have not saved a home yet" text="Tap the heart on any home to keep it here." actions={<Btn kind="p" to="/search">Find a home</Btn>} />;
  return (
    <Loaded of={homes}>
      {(all) => {
        const here = all.filter((h) => saved.has(h.id));
        return (
          <Page wide><Stack g={24}>
            <Head title="Saved homes" sub={here.length ? `${here.length} you can ask about now.` : 'None of these are free right now.'} />
            {saved.error && <Note tone="r" title="That did not work">{saved.error}</Note>}
            <Grid min={260}>{here.map((h) => <HomeCard key={h.id} home={h} saved onSave={() => saved.toggle(h.id)} />)}</Grid>
            {missing.length > 0 && gone.data && <Box><h2>Not in search right now</h2>{gone.data.map((g) => <HomeLine key={g.id} photo={g.photo} title={g.title || 'A home you saved'} sub={g.state === 'taken' ? 'Taken' : g.state === 'paused' ? 'Not taking enquiries right now' : 'No longer on Rentivo'} right={<Btn small onClick={() => saved.toggle(g.id)} label={`Remove ${g.title || 'this home'}`}>Remove</Btn>} />)}</Box>}
          </Stack></Page>
        );
      }}
    </Loaded>
  );
};
