import {expect,test} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {groupOpinionField,standaloneOpinionsFooter,standaloneOpinionsScript} from '../../../server/clipmentor/blueprint-review-board-opinions';

function board(revision:string){
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'"><h1>胭脂盘</h1>
 ${groupOpinionField('private-unit',0,false)}${groupOpinionField('second-unit',1,false)}
 ${standaloneOpinionsFooter()}${standaloneOpinionsScript(revision)}</html>`;
}

test('独立审片板刷新和下载保留逐组与整体意见，同路径的新稿单独保存',async({page},info)=>{
 const path=info.outputPath('board.html');
 await writeFile(path,board('first'));
 await page.goto(pathToFileURL(path).href);
 const download=page.getByRole('button',{name:'下载审核意见'});
 await expect(download).toBeDisabled();
 await page.getByText('第 2 组意见',{exact:true}).click();
 await page.getByRole('textbox',{name:'第 2 组意见'}).fill('刷尖要看清。\n请留下这一秒。');
 await page.getByRole('textbox',{name:'整体意见'}).fill('片尾再短一些。');
 await expect(page.getByRole('status')).toHaveText('草稿已保存在此浏览器。');
 await page.reload();
 await expect(page.getByRole('textbox',{name:'第 2 组意见'})).toHaveValue('刷尖要看清。\n请留下这一秒。');
 await expect(page.getByRole('textbox',{name:'整体意见'})).toHaveValue('片尾再短一些。');
 const ready=page.waitForEvent('download');
 await download.click();
 const file=await ready;
 expect(file.suggestedFilename()).toBe('胭脂盘-审核意见.txt');
 expect(await readFile((await file.path())!,'utf8')).toBe('胭脂盘 · 审核意见\n\n第 2 组意见\n刷尖要看清。\n请留下这一秒。\n\n整体意见\n片尾再短一些。\n');
 await writeFile(path,board('second'));
 await page.reload();
 await expect(download).toBeDisabled();
 await expect(page.getByRole('textbox',{name:'整体意见'})).toHaveValue('');
 await writeFile(path,board('first'));
 await page.reload();
 await expect(page.getByRole('textbox',{name:'整体意见'})).toHaveValue('片尾再短一些。');
 await page.getByRole('textbox',{name:'整体意见'}).fill('');
 await page.getByRole('textbox',{name:'第 2 组意见'}).fill('');
 await page.reload();
 await expect(download).toBeDisabled();
});

test('禁止浏览器存储时仍可下载，工作台意见选择器和组标识保持原协议',async({page},info)=>{
 const embedded=groupOpinionField('unit"2',1,true);
 expect(embedded).toContain('data-blueprint-opinion="unit&quot;2"');
 expect(embedded).not.toContain('data-review-note');
 expect(board('first')).not.toContain('private-unit');
 const path=info.outputPath('board.html');
 await writeFile(path,board('first'));
 await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new Error('disabled');}}));
 await page.goto(pathToFileURL(path).href);
 await page.getByRole('textbox',{name:'整体意见'}).fill('请再看一次片头。');
 await expect(page.getByRole('status')).toContainText('未能保存草稿');
 const ready=page.waitForEvent('download');
 await page.getByRole('button',{name:'下载审核意见'}).click();
 expect(await readFile((await (await ready).path())!,'utf8')).toContain('请再看一次片头。');
});

test('有一处草稿写入失败时，其他位置保存成功仍须提示下载',async({page},info)=>{
 const path=info.outputPath('board.html');
 await writeFile(path,board('first'));
 await page.addInitScript(()=>{
  const original=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
   if(value.length>8)throw new DOMException('Storage full','QuotaExceededError');
   original.call(this,key,value);
  };
 });
 await page.goto(pathToFileURL(path).href);
 await page.getByText('第 1 组意见',{exact:true}).click();
 const group=page.getByRole('textbox',{name:'第 1 组意见'});
 await group.fill('想保留演示中这个细节。');
 await page.getByRole('textbox',{name:'整体意见'}).fill('片尾再短些。');
 await expect(page.getByRole('status')).toContainText('未能保存草稿');
 await group.fill('留下刷尖。');
 await expect(page.getByRole('status')).toHaveText('草稿已保存在此浏览器。');
});
