async page => {
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.scene-badge')?.textContent.includes('实时仿真数据'));
  const sizes=[];
  for (const width of [375,768,1024,1440]) {
    await page.setViewportSize({width,height:900});
    const metrics=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
    if(metrics.scroll>metrics.width)throw new Error('Horizontal overflow: '+JSON.stringify(metrics));
    sizes.push(metrics);
  }
  await page.setViewportSize({width:1512,height:982});
  await page.getByRole('button',{name:'查看能力对照',exact:true}).click();
  await page.getByRole('dialog').waitFor({state:'visible'});
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.screenshot({path:'output/playwright/axis-twin-desktop.png',fullPage:true});
  return {result:'PASS',responsive:sizes,dialogEscape:true,status:await page.locator('.statusbar').innerText()};
}