(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // youth: how strong the country's juniors tend to be. lean: which skills its academies favour.
  const NEWGEN_NATIONS = {
    USA: { youth: 1.0, lean: 'physical', route: ['college programme', 'prep academy', 'pro pathway team'], first: ['Jaylen', 'Marcus', 'Isaiah', 'Trey', 'Malik', 'Cameron', 'Tyrese', 'Elijah', 'Darnell', 'Xavier'], last: ['Whitfield', 'Broussard', 'Tolliver', 'Hargrove', 'Mayfield', 'Gaines', 'Pettway', 'Langston', 'Ridley', 'Beckham'] },
    SRB: { youth: 0.7, lean: 'technical', route: ['Belgrade academy', 'Adriatic league club'], first: ['Nikola', 'Stefan', 'Luka', 'Vuk', 'Marko', 'Filip', 'Ognjen', 'Uros'], last: ['Jovanovic', 'Petrovic', 'Ilic', 'Markovic', 'Savic', 'Radovic', 'Stankovic', 'Lazic'] },
    FRA: { youth: 0.85, lean: 'physical', route: ['national institute', 'Pro A academy'], first: ['Mathis', 'Theo', 'Killian', 'Ousmane', 'Bilal', 'Hugo', 'Yanis', 'Moussa'], last: ['Traore', 'Lefevre', 'Mercier', 'Diarra', 'Rousseau', 'Camara', 'Girard', 'Fontaine'] },
    CAN: { youth: 0.8, lean: 'physical', route: ['Toronto prep school', 'college programme'], first: ['Liam', 'Andre', 'Josiah', 'Kyler', 'Emmanuel', 'Dorian', 'Nathan', 'Simi'], last: ['Campbell', 'Osei', 'Tremblay', 'Bennett', 'Adeyemi', 'Gagnon', 'Clarke', 'Morrison'] },
    GER: { youth: 0.65, lean: 'iq', route: ['Bundesliga academy', 'Berlin youth side'], first: ['Jonas', 'Lukas', 'Moritz', 'Tim', 'Elias', 'Felix', 'Maxim', 'Johann'], last: ['Schneider', 'Hoffmann', 'Weber', 'Krause', 'Vogel', 'Brandt', 'Lorenz', 'Seidel'] },
    ESP: { youth: 0.75, lean: 'technical', route: ['ACB academy', 'Madrid youth side'], first: ['Pablo', 'Hugo', 'Alvaro', 'Sergio', 'Izan', 'Marc', 'Adrian', 'Rafa'], last: ['Navarro', 'Serrano', 'Iglesias', 'Molina', 'Cabrera', 'Vidal', 'Fuentes', 'Pascual'] },
    AUS: { youth: 0.65, lean: 'iq', route: ['centre of excellence', 'NBL Next Star deal'], first: ['Jack', 'Cooper', 'Lachlan', 'Dyson', 'Riley', 'Koa', 'Mitch', 'Tyson'], last: ['Mackenzie', 'Hartley', 'Donovan', 'Thornton', 'Wallace', 'Fraser', 'Bowden', 'Pearce'] },
    JPN: { youth: 0.35, lean: 'shooting', route: ['B League youth side', 'high school powerhouse'], first: ['Haruto', 'Ren', 'Yuki', 'Sota', 'Kaito', 'Riku', 'Daiki', 'Takumi'], last: ['Tanaka', 'Kobayashi', 'Yamamoto', 'Fujita', 'Mori', 'Ishikawa', 'Ogawa', 'Hayashi'] },
    BRA: { youth: 0.5, lean: 'technical', route: ['NBB academy', 'Sao Paulo youth side'], first: ['Gabriel', 'Thiago', 'Caio', 'Matheus', 'Rafael', 'Joao', 'Vitor', 'Bruno'], last: ['Oliveira', 'Barbosa', 'Ferreira', 'Cardoso', 'Ribeiro', 'Moreira', 'Teixeira', 'Araujo'] },
    GRE: { youth: 0.55, lean: 'iq', route: ['Athens academy', 'Greek league club'], first: ['Giorgos', 'Nikos', 'Dimitris', 'Kostas', 'Alexandros', 'Vasilis', 'Thanos', 'Panos'], last: ['Papadakis', 'Nikolaidis', 'Georgiou', 'Vlachos', 'Karras', 'Dimou', 'Kallis', 'Stamatis'] },
    NGA: { youth: 0.55, lean: 'physical', route: ['Lagos academy', 'global academy'], first: ['Chidi', 'Emeka', 'Tobi', 'Ayo', 'Ikenna', 'Femi', 'Obinna', 'Kelechi'], last: ['Okonkwo', 'Adebayo', 'Eze', 'Balogun', 'Nwosu', 'Okoro', 'Afolabi', 'Chukwu'] },
    SSD: { youth: 0.45, lean: 'physical', route: ['Juba programme', 'global academy'], first: ['Deng', 'Majok', 'Kuol', 'Bol', 'Garang', 'Akec', 'Wani', 'Duop'], last: ['Mayen', 'Gatluak', 'Ajak', 'Lual', 'Makuach', 'Ater', 'Biel', 'Malual'] }
  };

  GM.data.NEWGEN_NATIONS = NEWGEN_NATIONS;
})(window.GM = window.GM || {});
