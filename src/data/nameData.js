(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  const list = text => text.trim().split(/\s*,\s*/);

  // Names for each country in the game. `share` is how many of 100 NBA players come from there.
  // Surnames are kept away from today's stars, so nobody is a real player by accident.
  const NAMES = {
    USA: {
      share: 62,
      first: list(`Jaylen, Marcus, Isaiah, Trey, Malik, Cameron, Tyrese, Elijah, Darnell, Xavier, Devon, Darius, Caleb, Jordan, Andre, Terrence, Donovan, Quincy, Brandon, Tyler,
        Austin, Desmond, Kendrick, Lamar, Jamal, Tariq, Amir, Zaire, Zion, Khalil, Rashad, Deshawn, Corey, Derrick, Isaac, Micah, Josiah, Miles, Julian, Avery,
        Grant, Cole, Wesley, Garrett, Spencer, Hunter, Mason, Logan, Evan, Noah, Reggie, Terrell, Maurice, Dante, Damon, Keyon, Jalon, Tre, Nasir, Kobe,
        Bryce, Chase, Dalton, Easton, Preston, Trent, Roderick, Cedric, Emmett, Silas, Ezekiel, Gideon, Rashawn, Tavion, Marquise, Kameron, Jarrett, Colby, Drew, Shane,
        Kellan, Roman, Devonte, Jabari, Jalen, Corey, Bryson, Nolan, Treyvon, Keegan, Malachi, Braxton, Carter, Weston, Grayson, Camden, Landen, Brock, Cade, Blake,
        Hakeem, Kareem, Chauncey, Jamal, Raheem, Jabril, Demarcus, Marquavius, Quinton, Antonio, Dominic, Raymond, Keith, Warren, Curtis, Troy, Rodney, Byron, Calvin, Darryl`),
      last: list(`Whitfield, Broussard, Tolliver, Hargrove, Mayfield, Gaines, Pettway, Langston, Ridley, Beckham, Mercer, Sterling, Vance, Brooks, Walsh, Kerr, Coleman, Bridgewater, Dawkins, Fairley,
        Goodwin, Hollis, Ingram, Jeffries, Kirkland, Lawson, McCray, Norwood, Overton, Parrish, Quarles, Rawls, Sadler, Tillman, Upshaw, Vaughn, Winslow, Yarbrough, Ashford, Battle,
        Calloway, Dupree, Eason, Franklin, Gentry, Holloway, Ivory, Joyner, Kimbrough, Ledbetter, Merriweather, Nesmith, Outlaw, Peoples, Roundtree, Stallworth, Thornhill, Underwood, Vickers, Wooten,
        Alston, Boykin, Crowder, Dorsey, Ellison, Fulton, Gilliam, Hampton, Jernigan, Knox, Lyles, Mobley, Newsome, Pruitt, Rucker, Spivey, Toler, Wingate, Womack, Baptiste,
        Cartwright, Daugherty, Everhart, Gallagher, Huffman, Keller, Lindsay, McAllister, Prescott, Sheffield, Stanton, Truitt, Weatherly, Zeller, Barksdale, Culpepper, Delaney, Fontenot, Haywood, Sinclair,
        Abernathy, Blackwell, Caldwell, Davenport, Fleming, Gaskins, Harrell, Jennings, Kendrick, Lockhart, Malone, Nichols, Odom, Pennington, Randolph, Strickland, Thornton, Whitaker, Yarber, Zimmerman,
        Benson, Chambers, Dickson, Easley, Faison, Garrett, Holcomb, Irvin, Justice, Kinsey, Lanier, Minter, Norwood, Oglesby, Pendergrass, Roberson, Samples, Treadwell, Utley, Vance`)
    },
    CAN: {
      share: 7,
      first: list(`Liam, Andre, Josiah, Kyler, Emmanuel, Dorian, Nathan, Simi, Marcus, Tristan, Olivier, Kwame, Jevon, Malcolm, Cory, Mathieu, Owen, Trae, Ibrahim, Shemar, Duncan, Xavier, Keon, Lucas,
        Caleb, Devon, Etienne, Felix, Gavin, Hakim, Jadon, Kai, Laurent, Maxime, Nolan, Pascal, Quentin, Remi, Sebastien, Theo, Vincent, Wyatt, Yannick, Zacharie`),
      last: list(`Campbell, Osei, Tremblay, Bennett, Adeyemi, Gagnon, Clarke, Morrison, Boucher, Ferguson, Lindo, Baptiste, Mensah, Fraser, Lapointe, Beaumont, Forrester, Asante, Pelletier, Drummond, Sinclair, Hylton, Bourque, Fairweather, Grantley, MacLeod,
        Belanger, Cote, Deschamps, Fortin, Gauthier, Hebert, Lachance, Leblanc, Martel, Nadeau, Ouellet, Paquette, Robichaud, Savoie, Tanguay, Vachon, Armstrong, Beattie, Callaghan, Delaney, Edwards, Findlay, Henderson, MacKinnon`)
    },
    FRA: {
      share: 6,
      first: list(`Mathis, Theo, Killian, Ousmane, Bilal, Hugo, Yanis, Moussa, Rayan, Enzo, Lucas, Ibrahima, Timothe, Adama, Noe, Sekou, Maxime, Amadou, Axel, Cheick, Bastien, Jordan, Malcolm, Clement,
        Arthur, Benoit, Cedric, Damien, Etienne, Florian, Gael, Julien, Kevin, Leo, Matteo, Nolan, Olivier, Quentin, Romain, Soren, Thomas, Valentin, Yohan, Zack`),
      last: list(`Traore, Lefevre, Mercier, Diarra, Rousseau, Camara, Girard, Fontaine, Coulibaly, Lambert, Sissoko, Moreau, Dembele, Garnier, Ndiaye, Chevalier, Konate, Faure, Bamba, Marchand, Keita, Dupuis, Cisse, Renard, Toure, Leclerc,
        Arnaud, Barbier, Bernard, Blanchard, Bonnet, Carpentier, Denis, Dumont, Fabre, Gautier, Guerin, Henry, Laurent, Lemoine, Masson, Meunier, Perrin, Picard, Roussel, Vidal, Blanc, Boyer, Giraud, Meyer`)
    },
    SRB: {
      share: 4,
      first: list(`Nikola, Stefan, Luka, Vuk, Marko, Filip, Ognjen, Uros, Aleksa, Dusan, Lazar, Milos, Nemanja, Petar, Strahinja, Vanja, Jovan, Mihajlo, Bogdan, Relja,
        Andrija, Boris, Danilo, Dejan, Dragan, Igor, Ilija, Ivan, Kosta, Matija, Milan, Mladen, Nebojsa, Novak, Pavle, Radovan, Savo, Tadija, Viktor, Zeljko`),
      last: list(`Jovanovic, Petrovic, Ilic, Markovic, Savic, Radovic, Stankovic, Lazic, Kovacevic, Milosevic, Djordjevic, Vukovic, Pavlovic, Nedovic, Simonovic, Tomic, Zivkovic, Bjelica, Cvetkovic, Dragic, Gajic, Marinkovic, Rakocevic, Stojanovic,
        Antic, Babic, Bozic, Cosic, Davidovic, Filipovic, Grujic, Ivanovic, Jankovic, Knezevic, Lukic, Matic, Nikolic, Obradovic, Popovic, Ristic, Simic, Todorovic, Urosevic, Vasic`)
    },
    GER: {
      share: 4,
      first: list(`Jonas, Lukas, Moritz, Tim, Elias, Felix, Maxim, Johann, Leon, Niklas, Paul, Finn, Julian, Oscar, Malik, Isaac, Tobias, Philipp, Joshua, Kilian, David, Jannik,
        Anton, Ben, Christoph, Dominik, Emil, Fabian, Henrik, Jakob, Karl, Lennart, Matteo, Nico, Oliver, Raphael, Sebastian, Simon, Stefan, Theo, Vincent, Yannik`),
      last: list(`Schneider, Hoffmann, Weber, Krause, Vogel, Brandt, Lorenz, Seidel, Bauer, Hartmann, Neumann, Richter, Zimmermann, Bonga, Kaiser, Wolff, Obiora, Albrecht, Busch, Franke, Kessler, Lindner, Sommer, Winkler,
        Baumann, Becker, Braun, Dietrich, Engel, Fischer, Fuchs, Graf, Hahn, Jaeger, Koch, Krueger, Lehmann, Meier, Mueller, Peters, Roth, Schaefer, Schulz, Stein, Werner, Ziegler`)
    },
    AUS: {
      share: 4,
      first: list(`Jack, Cooper, Lachlan, Dyson, Riley, Koa, Mitch, Tyson, Angus, Harrison, Jarrah, Kane, Brody, Lewis, Hamish, Bailey, Zac, Declan, Flynn, Jai, Nathan, Beau,
        Archer, Callum, Darcy, Eli, Finlay, Hayden, Isaac, Jaxon, Kieran, Liam, Mason, Ned, Oliver, Patrick, Quinn, Reid, Samuel, Tobias, William, Xavier`),
      last: list(`Mackenzie, Hartley, Donovan, Thornton, Wallace, Fraser, Bowden, Pearce, Hodgson, Lockyer, Barlow, Whitton, Cavanagh, Dempsey, Galloway, Ingles, Kerrigan, Naylor, Rafferty, Sutcliffe, Tuckwell, Weatherall, Yeend, Maddern,
        Aldridge, Brennan, Callaghan, Dalton, Fletcher, Gallagher, Hargrave, Jamieson, Kavanagh, Langdon, McGrath, Nolan, O'Connor, Patterson, Quigley, Redmond, Sullivan, Taggart, Walsh, Young`)
    },
    ESP: {
      share: 3,
      first: list(`Pablo, Hugo, Alvaro, Sergio, Izan, Marc, Adrian, Rafa, Mateo, Diego, Ivan, Joel, Carlos, Eric, Santi, Dario, Nacho, Guillem, Unai, Lucas, Aday, Oriol,
        Alejandro, Bernat, Cesar, Daniel, Eduardo, Ferran, Gonzalo, Hector, Iker, Jaime, Jorge, Marcos, Nicolas, Oscar, Pol, Raul, Ruben, Victor, Xavi, Yago`),
      last: list(`Navarro, Serrano, Iglesias, Molina, Cabrera, Vidal, Fuentes, Pascual, Alvarez, Mendez, Reyes, Ortega, Castillo, Dominguez, Herrero, Lozano, Marin, Prieto, Rubiales, Soler, Vega, Aguilar, Benitez, Crespo,
        Blanco, Calvo, Delgado, Espinosa, Gallardo, Hidalgo, Jimenez, Leon, Medina, Morales, Nieto, Pardo, Quintana, Ramos, Romero, Santana, Torres, Ubeda, Vazquez, Zamora`)
    },
    GRE: {
      share: 2,
      first: list(`Giorgos, Nikos, Dimitris, Kostas, Alexandros, Vasilis, Thanos, Panos, Ioannis, Michalis, Stefanos, Christos, Lefteris, Antonis, Spyros, Manolis, Petros, Ilias,
        Angelos, Charis, Evangelos, Filippos, Grigoris, Haris, Kyriakos, Leonidas, Marios, Nikolaos, Odysseas, Pavlos, Savvas, Sotiris, Stavros, Theodoros, Vangelis, Yiannis`),
      last: list(`Papadakis, Nikolaidis, Georgiou, Vlachos, Karras, Dimou, Kallis, Stamatis, Antoniou, Christodoulou, Makris, Pappas, Samaras, Tsakalidis, Zervas, Kotsis, Lambrou, Mantzaris, Xenakis, Economou,
        Alexiou, Basinas, Chalkias, Doukas, Eleftheriou, Fragkos, Galanis, Halkias, Katsaros, Loukas, Moraitis, Ninis, Oikonomidis, Pantazis, Rallis, Sidiropoulos, Theodoridis, Vasileiou`)
    },
    NGA: {
      share: 3,
      first: list(`Chidi, Emeka, Tobi, Ayo, Ikenna, Femi, Obinna, Kelechi, Chinedu, Tunde, Uche, Segun, Nnamdi, Kunle, Ebuka, Dayo, Jide, Olamide, Somto, Musa, Precious, Victor,
        Abubakar, Babatunde, Chike, Damilola, Efe, Gbolahan, Haruna, Ifeanyi, Kola, Lanre, Martins, Nonso, Osaze, Rotimi, Sola, Taiwo, Uzoma, Wale, Yakubu, Zubairu`),
      last: list(`Okonkwo, Eze, Balogun, Nwosu, Okoro, Afolabi, Chukwu, Okafor, Adeleke, Ibekwe, Nnadi, Ogunleye, Onyekachi, Obi, Uzoma, Adeniyi, Akande, Bello, Danjuma, Igwe, Mbah, Nwankwo, Olatunji, Umeh,
        Abiodun, Adeyinka, Agbaje, Bankole, Dike, Eboh, Fashola, Gbadamosi, Ibrahim, Lawal, Mohammed, Ndukwe, Oduola, Olawale, Sani, Suleiman, Tijani, Udo`)
    },
    SSD: {
      share: 2,
      first: list(`Deng, Majok, Kuol, Garang, Akec, Wani, Duop, Ajou, Bul, Chol, Gai, Jok, Kur, Madut, Makur, Mawien, Nuni, Peter, Reath, Thon, Yak, Ater,
        Ajak, Akol, Alier, Anyieth, Awol, Dhieu, Dut, Gak, Gatkuoth, James, John, Lual, Mabior, Malual, Mangok, Manyang, Marial, Ngor, Philip, Ring`),
      last: list(`Mayen, Gatluak, Ajak, Lual, Makuach, Biel, Malual, Akuei, Arop, Atem, Dau, Garang, Jongkuch, Koang, Kuany, Machar, Malek, Manyiel, Nyuon, Riak, Tut, Wek,
        Abiel, Akot, Bol, Choul, Diing, Gai, Goc, Jok, Kech, Kuot, Mading, Majak, Mangok, Mawut, Nhial, Nyang, Pach, Reng, Thok, Wol`)
    },
    BRA: {
      share: 2,
      first: list(`Gabriel, Thiago, Caio, Matheus, Rafael, Joao, Vitor, Bruno, Gustavo, Lucas, Leandro, Felipe, Danilo, Murilo, Igor, Renan, Yago, Marcelo, Davi, Henrique,
        Andre, Arthur, Bernardo, Diego, Eduardo, Fernando, Guilherme, Heitor, Julio, Kaua, Leonardo, Mauricio, Otavio, Pedro, Rodrigo, Samuel, Tiago, Vinicius, Wallace, Yuri`),
      last: list(`Oliveira, Barbosa, Ferreira, Cardoso, Ribeiro, Moreira, Teixeira, Araujo, Azevedo, Batista, Carvalho, Dias, Fonseca, Guimaraes, Lacerda, Machado, Nogueira, Pacheco, Queiroz, Rocha, Siqueira, Vasconcelos,
        Almeida, Amaral, Andrade, Braga, Campos, Costa, Duarte, Esteves, Freitas, Guedes, Leal, Lima, Martins, Mendes, Moraes, Neves, Pereira, Ramos, Sales, Soares`)
    },
    JPN: {
      share: 1,
      first: list(`Haruto, Ren, Yuki, Sota, Kaito, Riku, Daiki, Takumi, Keisei, Hiroto, Shun, Yuta, Kosuke, Makoto, Ryo, Tatsuya, Yudai, Kenta, Naoki, Soma,
        Aoi, Fumiya, Hayato, Itsuki, Jun, Kazuki, Kohei, Minato, Noboru, Ryota, Shinji, Sho, Sora, Taiga, Tsubasa, Wataru, Yamato, Yuto, Zen`),
      last: list(`Tanaka, Kobayashi, Yamamoto, Fujita, Mori, Ishikawa, Ogawa, Hayashi, Sato, Nakamura, Kimura, Shimizu, Matsuda, Hasegawa, Endo, Aoki, Maeda, Okada, Sakamoto, Ueda,
        Abe, Baba, Chiba, Deguchi, Fukuda, Goto, Harada, Ikeda, Kato, Miura, Nakajima, Ohashi, Saito, Suzuki, Takahashi, Watanabe, Yamada, Yoshida`)
    }
  };

  GM.data.NAMES = NAMES;
})(window.GM = window.GM || {});
