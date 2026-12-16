import type { Detection, DomHints, PageInfo } from './detect';
import type { ExportFile, Series, Settings, SiteMode, SiteState, Status } from './library';

export type TabStatus = 'saved' | 'ask' | 'none' | 'off' | 'watching';

export interface TabState {
  url: string;
  status: TabStatus;
  detection?: Detection;
  seriesId?: string;
}

export type Message =
  | { type: 'getTab'; tabId: number }
  | { type: 'confirm'; tabId: number }
  | { type: 'fix'; tabId: number; seriesTitle: string; chapter: number; seriesId?: string }
  | { type: 'setMode'; domain: string; mode: SiteMode; tabId?: number }
  | { type: 'updateSeries'; id: string; patch: Partial<Pick<Series, 'title' | 'status'>> }
  | { type: 'deleteSeries'; id: string }
  | { type: 'export' }
  | { type: 'import'; data: ExportFile }
  | { type: 'setSettings'; patch: Partial<Settings> }
  | { type: 'fetchCovers' }
  // from the page tracker content script
  | { type: 'pageSeen' | 'pageRead'; page: PageInfo; hints: DomHints };

export interface TabView {
  tab?: TabState;
  domain?: string;
  site?: SiteState;
  series?: Series;
}

export type { Status };
