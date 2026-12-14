import { describe, expect, it } from 'vitest';
import { homeGreeting, nightLine } from '../shared/greeting';

describe('home greeting by local time', () => {
  it('uses the custom night message from midnight to 5', () => {
    expect(homeGreeting(0, 'Aviral')).toBe('Abhi tak soye nahi, Aviral?');
    expect(homeGreeting(4, 'Aviral')).toBe('Abhi tak soye nahi, Aviral?');
    expect(nightLine(2, 3)).toBeTruthy();
  });

  it('uses day greetings after 5', () => {
    expect(homeGreeting(5, 'Aviral')).toBe('Good morning, Aviral');
    expect(homeGreeting(12, 'Aviral')).toBe('Good afternoon, Aviral');
    expect(homeGreeting(17, 'Aviral')).toBe('Good evening, Aviral');
    expect(homeGreeting(22, 'Aviral')).toBe('Good night, Aviral');
    expect(nightLine(9, 3)).toBeNull();
  });
});
