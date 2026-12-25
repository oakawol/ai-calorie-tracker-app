import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';

function modalVisibility(path:string,scope:Record<string,unknown>):boolean[] {
  const file=ts.createSourceFile(path,readFileSync(path,'utf8'),ts.ScriptTarget.ESNext,true,ts.ScriptKind.TSX);
  const result:boolean[]=[];
  const visit=(node:ts.Node)=>{
    if ((ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)) && node.tagName.getText(file)==='Modal') {
      const attr=node.attributes.properties.find(p=>ts.isJsxAttribute(p)&&p.name.getText(file)==='visible');
      if (!attr || !ts.isJsxAttribute(attr) || !attr.initializer || !ts.isJsxExpression(attr.initializer)||!attr.initializer.expression) throw new Error('Missing native Modal visible expression');
      result.push(new Function(...Object.keys(scope),'return Boolean('+attr.initializer.expression.getText(file)+')')(...Object.values(scope)));
    }
    ts.forEachChild(node,visit);
  };
  visit(file);
  return result;
}

describe('Coach native overlays follow actual focus, preserving logical drafts and voice interruption state',()=>{
  it('drawer, memory and rename sheets cannot obscure another app tab',()=>{
    const logical={memoryOpen:true,drawer:true,menuFor:{id:'draft'}};
    expect(modalVisibility('client/screens/AiChatScreen.tsx',{...logical,screenFocused:false})).toEqual([false,false,false]);
    expect(modalVisibility('client/screens/AiChatScreen.tsx',{...logical,screenFocused:true})).toEqual([true,true,true]);
  });
  it('voice, Plus and Settings are presented only while focused and logically open',()=>{
    const logical={visible:true,plusOpen:true,settingsOpen:true};
    expect(modalVisibility('client/AiCoachVoiceModal.tsx',{...logical,focused:false})).toEqual([false,false,false]);
    expect(modalVisibility('client/AiCoachVoiceModal.tsx',{...logical,focused:true})).toEqual([true,true,true]);
    expect(modalVisibility('client/AiCoachVoiceModal.tsx',{...logical,visible:false,focused:true})).toEqual([false,false,false]);
  });
});
