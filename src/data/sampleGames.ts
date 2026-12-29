export interface SampleGame {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  pgn: string;
}

export const SAMPLE_GAMES: SampleGame[] = [
  {
    id: 'opera-game-1858',
    title: 'The Opera Game (1858)',
    subtitle: 'Paul Morphy vs. Duke Karl & Count Isouard · 17 moves',
    badge: 'Sacrifices & Mate',
    pgn: `[Event "Paris Opera"]
[Site "Paris FRA"]
[Date "1858.11.02"]
[Round "?"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]
[ECO "C41"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7
14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`,
  },
  {
    id: 'kasparov-immortal-1999',
    title: "Kasparov's Immortal (1999)",
    subtitle: 'Garry Kasparov vs. Veselin Topalov · 44 moves',
    badge: 'Masterpiece',
    pgn: `[Event "Hoogovens Group A"]
[Site "Wijk aan Zee NED"]
[Date "1999.01.20"]
[Round "4"]
[White "Garry Kasparov"]
[Black "Veselin Topalov"]
[Result "1-0"]
[WhiteElo "2812"]
[BlackElo "2700"]
[ECO "B07"]

1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Be3 Bg7 5. Qd2 c6 6. f3 b5 7. Nge2 Nbd7
8. Bh6 Bxh6 9. Qxh6 Bb7 10. a3 e5 11. O-O-O Qe7 12. Kb1 a6 13. Nc1 O-O-O
14. Nb3 exd4 15. Rxd4 c5 16. Rd1 Nb6 17. g3 Kb8 18. Na5 Ba8 19. Bh3 d5
20. Qf4+ Ka7 21. Rhe1 d4 22. Nd5 Nbxd5 23. exd5 Qd6 24. Rxd4 cxd4 25. Re7+ Kb6
26. Qxd4+ Kxa5 27. b4+ Ka4 28. Qc3 Qxd5 29. Ra7 Bb7 30. Rxb7 Qc4 31. Qxf6 Kxa3
32. Qxa6+ Kxb4 33. c3+ Kxc3 34. Qa1+ Kd2 35. Qb2+ Kd1 36. Bf1 Rd2 37. Rd7 Rxd7
38. Bxc4 bxc4 39. Qxh8 Rd3 40. Qa8 c3 41. Qa4+ Ke1 42. f4 f5 43. Kc1 Rd2 44. Qa7 1-0`,
  },
  {
    id: 'club-tactical-thriller',
    title: 'Club-Level Tactical Rollercoaster',
    subtitle: 'Italian Game with blunders, missed wins & tactics · 22 moves',
    badge: 'Great for Retry',
    pgn: `[Event "Rapid 10+0"]
[Site "Online"]
[Date "2026.06.14"]
[White "ClubPlayer_W"]
[Black "ClubPlayer_B"]
[Result "1-0"]
[WhiteElo "1280"]
[BlackElo "1240"]
[ECO "C50"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 6. O-O O-O 7. Bb3 h6
8. Nbd2 a6 9. Re1 Bg4 10. h3 Bh5 11. Nf1 Qd7 12. Ng3 Bg6 13. Nh4 Bh7
14. Qf3 Na5 15. Bc2 Nc6 16. Bxh6 gxh6 17. Qxf6 Qe6 18. Nh5 Qxf6 19. Nxf6+ Kg7
20. Nd7 Rfd8 21. Nxc5 dxc5 22. Nf5+ Bxf5 23. exf5 Kf6 24. g4 Kg5 25. Re4 Rd6
26. Rae1 f6 27. Kg2 h5 28. Kg3 h4+ 29. Kg2 Rad8 30. R1e3 b5 31. a3 a5 32. Kf3 1-0`,
  },
];
