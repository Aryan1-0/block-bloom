// Block Bloom — rewarded ads.
//
// showRewardedAd() resolves true when the player has earned the reward, false otherwise.
// No ad network is connected yet, so this shows a short in-house "ad break" screen.
// To go live, replace the body of showRewardedAd() with your provider's rewarded-ad call
// (for example AdMob rewarded ads in the Android app, or a web rewarded-ad SDK),
// resolving true only from the provider's "reward earned" callback.

const $ = (id) => document.getElementById(id);
const AD_SECONDS = 5;

export function adsAvailable() {
  return true; // a real provider would report whether an ad is loaded and ready
}

export function showRewardedAd(label = 'Claim Reward') {
  return new Promise((resolve) => {
    const box = $('adbreak'), count = $('ad-count'), bar = $('ad-bar'), close = $('ad-close');
    box.classList.remove('hidden');
    close.classList.add('hidden');
    close.textContent = label;
    const t0 = performance.now();
    let raf = 0;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / (AD_SECONDS * 1000));
      bar.style.width = (k * 100).toFixed(1) + '%';
      count.textContent = Math.ceil(AD_SECONDS * (1 - k));
      if (k < 1) raf = requestAnimationFrame(step);
      else close.classList.remove('hidden');
    };
    raf = requestAnimationFrame(step);
    close.onclick = () => {
      cancelAnimationFrame(raf);
      box.classList.add('hidden');
      resolve(true);
    };
  });
}
