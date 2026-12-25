import { describe,it,expect } from 'vitest';
import { shouldFollowAppendedMessage } from '../shared/roomChatLogic';

describe('append-only chat viewport following',()=>{
 const own={id:'older-own',userId:'me'}, peer={id:'newer-peer',userId:'peer'};
 it('removing a newer message does not yank history to older own row',()=>{
  for(const atEnd of [false,true]) {
   expect(shouldFollowAppendedMessage([own,peer],[own],'me',atEnd)).toBe(false);
   expect(shouldFollowAppendedMessage([own,peer],[peer,own],'me',atEnd)).toBe(false);
  }
 });
 it('a first own message follows into the empty chat, and true-end peers follow',()=>{
  expect(shouldFollowAppendedMessage([],[own],'me',false)).toBe(true);
  expect(shouldFollowAppendedMessage([],[peer],'me',true)).toBe(true);
  expect(shouldFollowAppendedMessage([],[peer],'me',false)).toBe(false);
  expect(shouldFollowAppendedMessage([],[own],'me',true,true)).toBe(false);
 });
});
