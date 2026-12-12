import { beforeEach,describe,expect,it,vi } from 'vitest';
const state=vi.hoisted(()=>({os:'ios',environment:'standalone',oauth:vi.fn(),exchange:vi.fn(),browser:vi.fn()}));
vi.mock('react-native',()=>({Platform:{get OS(){return state.os;}}}));
vi.mock('expo-constants',()=>({default:{get executionEnvironment(){return state.environment;}},ExecutionEnvironment:{StoreClient:'storeClient'}}));
vi.mock('expo-web-browser',()=>({openAuthSessionAsync:state.browser}));
vi.mock('../src/lib/supabase',()=>({supabase:{auth:{signInWithOAuth:state.oauth,exchangeCodeForSession:state.exchange}}}));
beforeEach(()=>{vi.resetModules();vi.clearAllMocks();state.os='ios';state.environment='standalone';state.oauth.mockResolvedValue({data:{url:'https://backend.test/auth/v1/authorize?provider=google'},error:null});state.exchange.mockResolvedValue({error:null});state.browser.mockResolvedValue({type:'success',url:'reshape://auth/callback?code=pkce-test-code'});});
describe('Google OAuth PKCE flow',()=>{
  it('uses the app redirect and exchanges only the returned authorization code',async()=>{
    const {signInWithGoogle}=await import('../src/lib/oauth');await signInWithGoogle();
    expect(state.oauth).toHaveBeenCalledWith({provider:'google',options:{redirectTo:'reshape://auth/callback',skipBrowserRedirect:true}});
    expect(state.browser).toHaveBeenCalledWith(expect.stringContaining('backend.test'),'reshape://auth/callback');expect(state.exchange).toHaveBeenCalledWith('pkce-test-code');
  });
  it('refuses Expo Go and handles cancellation without creating a session',async()=>{
    const {signInWithGoogle}=await import('../src/lib/oauth');state.environment='storeClient';await expect(signInWithGoogle()).rejects.toThrow('development or production build');expect(state.oauth).not.toHaveBeenCalled();
    state.environment='standalone';state.browser.mockResolvedValue({type:'cancel'});await expect(signInWithGoogle()).rejects.toThrow('cancelled');expect(state.exchange).not.toHaveBeenCalled();
  });
  it('rejects unexpected callback origins and provider errors',async()=>{
    const {signInWithGoogle,finishGoogleSignIn}=await import('../src/lib/oauth');state.browser.mockResolvedValue({type:'success',url:'https://attacker.test/?code=bad'});await expect(signInWithGoogle()).rejects.toThrow('unexpected');expect(state.exchange).not.toHaveBeenCalled();
    await expect(finishGoogleSignIn('reshape://auth/callback?error=access_denied')).rejects.toThrow('could not finish');
    await expect(finishGoogleSignIn('reshape://auth/callback')).rejects.toThrow('did not return a session');
    state.exchange.mockResolvedValue({error:{message:'Invalid verifier'}});await expect(finishGoogleSignIn('reshape://auth/callback?code=bad')).rejects.toThrow('could not be verified');
  });
});
