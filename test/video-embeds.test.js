'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { videos } = require('../shared/domain');
const { renderEntryVideoLinks } = require('../server/inline-content');

test('common YouTube links identify the same privacy-enhanced embed', () => {
  const id = 'M7lc1UVf-VE';
  const expected = {
    provider:'YouTube',url:'https://www.youtube.com/watch?v='+id,embedUrl:'https://www.youtube-nocookie.com/embed/'+id,
  };
  for (const url of [
    'https://youtu.be/'+id+'?si=referral', 'https://m.youtube.com/watch?v='+id, 'https://www.youtube.com/shorts/'+id,
  ]) assert.deepEqual(videos.parseUrl(url), expected);
});

test('Vimeo retains valid unlisted hashes and drops unrelated parameters', () => {
  assert.deepEqual(videos.parseUrl('https://player.vimeo.com/video/123456789?h=913062c8ff&autoplay=1'), {
    provider:'Vimeo',url:'https://vimeo.com/123456789/913062c8ff',
    embedUrl:'https://player.vimeo.com/video/123456789?h=913062c8ff',
  });
  assert.equal(videos.parseUrl('https://player.vimeo.com/video/123456789?h=malformed'), null);
});

test('an entry can store and recover canonical attachments without emitting provider frames on export', () => {
  const a = videos.parseUrl('https://youtu.be/M7lc1UVf-VE');
  const b = videos.parseUrl('https://vimeo.com/987654321');
  const stored = videos.join('Първи ред.', [a,b,a]);
  assert.deepEqual(videos.split(stored), {text:'Първи ред.',videos:[a,b]});
  const links = renderEntryVideoLinks(videos.split(stored).videos);
  assert.match(links, /https:\/\/vimeo\.com\/987654321/);
  assert.doesNotMatch(links, /iframe/);
});

test('similar-looking hosts and pasted markup stay ordinary text', () => {
  for (const source of [
    'http://www.youtube.com/watch?v=M7lc1UVf-VE',
    'https://youtube.com.example.org/watch?v=M7lc1UVf-VE',
    'https://www.youtube.com:444/watch?v=M7lc1UVf-VE',
    'https://name@www.youtube.com/watch?v=M7lc1UVf-VE',
    'javascript:alert(0)',
    '<iframe src="https://youtu.be/M7lc1UVf-VE"></iframe>',
  ]) {
    assert.equal(videos.parseUrl(source), null);
    assert.deepEqual(videos.split('[video]'+source+'[/video]'), {
      text:'[video]'+source+'[/video]',videos:[],
    });
  }
});
