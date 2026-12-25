import { beforeEach, describe, expect, it, vi } from 'vitest';
const { manipulate, deleted, platform } = vi.hoisted(() => ({
  manipulate: vi.fn(), deleted: vi.fn(), platform: { OS:'android' },
}));
vi.mock('react-native', () => ({Platform:platform}));
vi.mock('expo-image-manipulator', () => ({manipulateAsync:manipulate, SaveFormat:{JPEG:'jpeg'}, FlipType:{Horizontal:'horizontal',Vertical:'vertical'}}));
vi.mock('expo-file-system', () => ({File: class {
  exists = true;
  size = 0;
  constructor(private uri:string) {}
  delete(){deleted(this.uri);}
}}));
import { orientedPhotoDisplayUri, preparePhotoBase64, PHOTO_FORMAT_ERROR } from '../src/services/preparePhoto';
const source='file:///source.jpg';
const first='file:///cache/first.jpg';
const second='file:///cache/second.jpg';
const base64=Buffer.from([255,216,255,218,0,2,255,217]).toString('base64');
const photo=(uri:string,width=2000,height=1000)=>({uri,width,height,base64});
beforeEach(() => {manipulate.mockReset(); deleted.mockReset(); platform.OS='android';});

describe('Photo manipulation cache ownership',()=>{
  it('removes a created JPEG after handing base64 to caller, not the source',async()=>{
    manipulate.mockResolvedValueOnce(photo(first));
    expect(await preparePhotoBase64(source,2000,1000)).toBe(base64);
    expect(deleted.mock.calls).toEqual([[first]]);
    manipulate.mockResolvedValueOnce(photo(source));
    expect(await preparePhotoBase64(source,2000,1000)).toBe(base64);
    expect(deleted).toHaveBeenCalledTimes(1);
  });
  it('cleans both stages, including failed encode and missing base64',async()=>{
    manipulate.mockResolvedValueOnce(photo(first)).mockResolvedValueOnce(photo(second));
    expect(await preparePhotoBase64(source)).toBe(base64);
    expect(deleted.mock.calls).toEqual([[first],[second]]);
    deleted.mockReset();
    manipulate.mockResolvedValueOnce(photo(first)).mockRejectedValueOnce(new Error('failed'));
    await expect(preparePhotoBase64(source)).rejects.toThrow(PHOTO_FORMAT_ERROR);
    expect(deleted.mock.calls).toEqual([[first]]);
    deleted.mockReset();
    manipulate.mockResolvedValueOnce({uri:second, width:10,height:10});
    await expect(preparePhotoBase64(source,100,100)).rejects.toThrow(PHOTO_FORMAT_ERROR);
    expect(deleted.mock.calls).toEqual([[second]]);
  });
  it('cleans only intermediate display output and keeps the returned URI',async()=>{
    manipulate.mockResolvedValueOnce(photo(first)).mockResolvedValueOnce(photo(second));
    expect(await orientedPhotoDisplayUri(source,{maxSide:1024})).toBe(second);
    expect(deleted.mock.calls).toEqual([[first]]);
    deleted.mockReset();
    manipulate.mockResolvedValueOnce(photo(first,100,100));
    expect(await orientedPhotoDisplayUri(source,{maxSide:1024})).toBe(first);
    expect(deleted).not.toHaveBeenCalled();
  });
  it('removes the intermediate display result on a failed resize and leaves web unchanged',async()=>{
    manipulate.mockResolvedValueOnce(photo(first)).mockRejectedValueOnce(new Error('failed'));
    await expect(orientedPhotoDisplayUri(source,{maxSide:1024})).rejects.toThrow('failed');
    expect(deleted.mock.calls).toEqual([[first]]);
    deleted.mockReset();
    platform.OS='web';
    manipulate.mockResolvedValueOnce(photo(first));
    await preparePhotoBase64(source,100,100);
    expect(deleted).not.toHaveBeenCalled();
  });
});

it('fails cleanly and removes the temporary JPEG when native compression returns an incomplete image', async () => {
  manipulate.mockResolvedValueOnce({...photo(first), base64:Buffer.from([255,216,255,217]).toString('base64')});
  await expect(preparePhotoBase64(source,100,100)).rejects.toThrow(PHOTO_FORMAT_ERROR);
  expect(deleted.mock.calls).toEqual([[first]]);
});
