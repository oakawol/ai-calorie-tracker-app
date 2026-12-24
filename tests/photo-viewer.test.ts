import { describe, expect, it } from 'vitest';
import {
  buildViewerAlbum,
  viewerCanNext,
  viewerCanPrev,
  viewerControlsToggleAllowed,
  viewerIndex,
  viewerNavAllowed,
  viewerSwipeDirection,
} from '../shared/photoViewer';

const photo = (id: string, createdAt: number) => ({ id, kind: 'image', createdAt });

describe('photo viewer gallery', () => {
  it('single photo walks every loaded chat photo in chat order', () => {
    const loaded = [photo('b', 2), photo('a', 1), { id: 't', kind: 'text', createdAt: 3 }, photo('c', 4)];
    const album = buildViewerAlbum(photo('b', 2), undefined, loaded);
    expect(album?.map(item => item.id)).toEqual(['a', 'b', 'c']);
    expect(viewerIndex(album, 'b')).toBe(1);
    expect(viewerCanPrev(album, 'b')).toBe(true);
    expect(viewerCanNext(album, 'b')).toBe(true);
    expect(viewerCanPrev(album, 'a')).toBe(false);
    expect(viewerCanNext(album, 'c')).toBe(false);
  });

  it('real album order is preserved as passed', () => {
    const album = [photo('z', 9), photo('y', 1)];
    expect(buildViewerAlbum(album[0]!, album, [photo('a', 0)])?.map(item => item.id)).toEqual(['z', 'y']);
  });

  it('explicit partially loaded album stays singleton until its remaining photos arrive', () => {
    const loaded = [photo('unrelated',1),photo('a1',2)];
    expect(buildViewerAlbum(loaded[1]!,[loaded[1]!],loaded,true)?.map(item=>item.id)).toEqual(['a1']);
    expect(buildViewerAlbum(loaded[1]!,undefined,loaded)?.map(item=>item.id)).toEqual(['unrelated','a1']);
  });

  it('one photo only stays single with no arrows', () => {
    const album = buildViewerAlbum(photo('a', 1), undefined, [photo('a', 1)]);
    expect(album).toBeUndefined();
    expect(viewerCanPrev(album, 'a')).toBe(false);
    expect(viewerCanNext(album, 'a')).toBe(false);
  });

  it('deleted photos never enter the gallery', () => {
    const loaded = [photo('a', 1), { ...photo('b', 2), deleted: true }, photo('c', 3)];
    expect(buildViewerAlbum(photo('a', 1), undefined, loaded)?.map(item => item.id)).toEqual(['a', 'c']);
  });
});

describe('photo viewer gestures', () => {
  it('swipe needs clear horizontal travel', () => {
    expect(viewerSwipeDirection(-80, 10)).toBe(1);
    expect(viewerSwipeDirection(80, 10)).toBe(-1);
    expect(viewerSwipeDirection(-40, 0)).toBe(0);
    expect(viewerSwipeDirection(-80, 70)).toBe(0);
    expect(viewerSwipeDirection(0, 120)).toBe(0);
  });

  it('one touch cannot navigate twice', () => {
    expect(viewerNavAllowed(1000, 1100)).toBe(false);
    expect(viewerNavAllowed(1000, 1500)).toBe(true);
  });

  it('opening tap cannot hide the controls', () => {
    expect(viewerControlsToggleAllowed(1000, 1100)).toBe(false);
    expect(viewerControlsToggleAllowed(1000, 1600)).toBe(true);
  });
});
