// Words you never want shown on screen or read out by the hosts. Lowercase.
//
// BLOCKED_WORDS    matched as whole words (so "class" is fine even though it has "ass" in it).
//                  Endings like -s, -er, -ing are matched too. The filter is also smart about:
//                  stretched letters (peeeenis), look-alike symbols (b00bs), fancy fonts and
//                  accents, hidden spaces, and words split or stuck together
//                  ("pen is", "p e n i s", "ga be horn", "gabehorn").
//                  Phrases with spaces are fine ("kill yourself").
// BLOCKED_ANYWHERE blocked even INSIDE another word ("mypenis99", "xxboobsxx").
//                  Only put long, unmistakable words here.
//
// Add more words any time. If a word sounds bad when read aloud by the voice, add its
// spelling variants too (the filter cannot hear, it only reads letters).
module.exports = {
  BLOCKED_WORDS: [
    // swearing
    'fuck', 'fucking', 'fucker', 'motherfucker', 'fuk', 'fck', 'fuc', 'phuck',
    'shit', 'shyt', 'bullshit', 'bitch', 'biatch', 'bytch', 'asshole', 'bastard',
    'dick', 'cock', 'pussy', 'cunt', 'whore', 'slut', 'twat', 'wank', 'wanker', 'prick',
    // sexual
    'penis', 'penus', 'pennis', 'peenis', 'pene',
    'vagina', 'boob', 'boobs', 'boobies', 'tits', 'titties', 'titty',
    'sex', 'porn', 'porno', 'pornhub', 'nude', 'nudes', 'horny', 'cum', 'cumshot',
    'blowjob', 'handjob', 'dildo', 'anal', 'masturbate', 'orgasm', 'erection', 'boner', 'jizz',
    'rape', 'rapist', 'pedo', 'pedophile',
    // names/phrases that sound bad when read aloud
    'gabe horn', 'gaybe horn', 'esmiringhoy', 'esmiring hoy',
    // words spelled the way they sound, so the voice never reads them out
    'pennies',                                   // sounds like penis
    'deal dough', 'dil does', 'dill does', 'dildoes',   // dildo
    'poo sea', 'poo see',                        // pussy
    'ope itch', 'ope itches',                    // bitch
    'rey pist', 'ray pist', 'ray pissed',        // rapist
    'raping', 'ray ping', 'rey ping', 'ray ping minors', 'ray ping miners', // raping minors
    'jack off', 'jacking off', 'jack king hoff', 'jack king off', // jacking off
    'sea pea',                                   // CP
    'secso fender', 'sexo fender', 'sex offender', // sex offender
    'trump oiled up', 'oiled up',
    // topics the hosts must never say or read out
    'palestine', 'palestinian', 'suicide', 'sue side', 'sue sigh side', 'genocide', 'jenna side', 'genna side', 'jenny side',
    // hate and harassment
    'nigger', 'nigga', 'faggot', 'fag', 'retard', 'tranny', 'kike', 'chink', 'spic',
    // slurs spelled the way they sound
    'niga', 'nigah', 'niggah', 'nigguh', 'nigha', 'nigur', 'nigre', 'nygur', 'nyger', 'nyga', 'nygga', 'nyggah', 'neegah', 'nibba', 'nibber',
    'faggit', 'fagit', 'faget', 'fagot', 'phaggot', 'ritard', 'retahd',
    'dyke', 'paki', 'gook', 'wetback', 'beaner',
    'kys', 'kill yourself',
    // Arabic (starter list: please review, add more)
    'شرموطة', 'شرموط', 'عاهرة', 'قحبة', 'منيوك', 'كسمك', 'كس امك', 'كس', 'عرص', 'طيز',
    'sharmouta', 'sharmota', 'kosomak', 'kos omak',
    // Filipino (starter list: please review, add more)
    'puta', 'putangina', 'putang ina', 'tangina', 'gago', 'tarantado', 'pakyu', 'puki', 'kantot', 'burat', 'titi'
  ],

  BLOCKED_ANYWHERE: [
    'penis', 'penus', 'boobs', 'boobies', 'porn', 'blowjob', 'dildo', 'nigger', 'nigga', 'faggot', 'gabehorn', 'esmiringhoy', 'nigguh', 'niggah', 'nygur', 'nygga'
  ]
};