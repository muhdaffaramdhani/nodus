import { useState } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import { MapCanvas } from '@/components/map/MapCanvas';
import { Button } from '@/components/ui/button';
import { DUMMY_MAP_LARGE, DUMMY_MAP_SMALL } from '@/fixtures/dummy-maps';

export default function MapPreviewPage() {
  const [preset, setPreset] = useState<'small' | 'large'>('small');
  const activeData = preset === 'small' ? DUMMY_MAP_SMALL : DUMMY_MAP_LARGE;

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <AppHeader />

      <div className="flex items-center justify-between border-b border-border bg-surface px-4 py-2 sm:px-8">
        <div className="text-sm font-semibold text-foreground">
          Pratinjau Kanvas Peta ({activeData.nodes.length} simpul)
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={preset === 'small' ? 'primary' : 'secondary'}
            onClick={() => setPreset('small')}
          >
            10 Simpul
          </Button>
          <Button
            size="sm"
            variant={preset === 'large' ? 'primary' : 'secondary'}
            onClick={() => setPreset('large')}
          >
            60 Simpul
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        <MapCanvas key={preset} data={activeData} />
      </div>
    </div>
  );
}
