// Comprehensive Cascading Country -> All Cities / Provinces dataset for Setup Wizard & Site Settings
export const COUNTRIES = [
  {
    code: "DE",
    name: "Germany",
    cities: [
      "Aachen", "Augsburg", "Berlin", "Bielefeld", "Bochum", "Bonn", "Braunschweig", "Bremen",
      "Chemnitz", "Cologne", "Darmstadt", "Dortmund", "Dresden", "Duisburg", "Düsseldorf",
      "Erfurt", "Essen", "Frankfurt", "Freiburg", "Gelsenkirchen", "Halle", "Hamburg",
      "Hanover", "Heidelberg", "Ingolstadt", "Jena", "Karlsruhe", "Kassel", "Kiel", "Koblenz",
      "Krefeld", "Leipzig", "Lübeck", "Magdeburg", "Mainz", "Mannheim", "Mönchengladbach",
      "Mülheim", "Munich", "Münster", "Nuremberg", "Oberhausen", "Offenbach", "Oldenburg",
      "Osnabrück", "Paderborn", "Potsdam", "Regensburg", "Rostock", "Saarbrücken", "Schwerin",
      "Solingen", "Stuttgart", "Trier", "Ulm", "Wiesbaden", "Wolfsburg", "Wuppertal", "Würzburg",
    ],
  },
  {
    code: "NL",
    name: "Netherlands",
    cities: [
      "Alkmaar", "Almere", "Alphen aan den Rijn", "Amersfoort", "Amstelveen", "Amsterdam",
      "Apeldoorn", "Arnhem", "Assen", "Bergen op Zoom", "Breda", "Delft", "Deventer",
      "Dordrecht", "Ede", "Eindhoven", "Emmen", "Enschede", "Gouda", "Groningen", "Haarlem",
      "Haarlemmermeer", "Heerlen", "Helmond", "Hengelo", "Hilversum", "Hoofddorp", "Hoorn",
      "Leeuwarden", "Leiden", "Lelystad", "Maastricht", "Middelburg", "Nijmegen", "Oss",
      "Purmerend", "Roermond", "Roosendaal", "Rotterdam", "Schiedam", "Schiphol-Rijk",
      "'s-Hertogenbosch", "Sittard-Geleen", "Spijkenisse", "The Hague", "Tilburg", "Utrecht",
      "Veenendaal", "Venlo", "Vlaardingen", "Zaandam", "Zoetermeer", "Zwolle",
    ],
  },
  {
    code: "GB",
    name: "United Kingdom",
    cities: [
      "Aberdeen", "Bath", "Belfast", "Birmingham", "Blackpool", "Bolton", "Bournemouth",
      "Bradford", "Brighton", "Bristol", "Cambridge", "Canterbury", "Cardiff", "Carlisle",
      "Chelmsford", "Chester", "Colchester", "Coventry", "Crawley", "Derby", "Derry",
      "Doncaster", "Dundee", "Durham", "Edinburgh", "Exeter", "Farnborough", "Glasgow",
      "Gloucester", "Guildford", "Hemel Hempstead", "Huddersfield", "Hull", "Inverness",
      "Ipswich", "Kingston upon Thames", "Lancaster", "Leeds", "Leicester", "Lincoln",
      "Liverpool", "London", "Luton", "Manchester", "Middlesbrough", "Milton Keynes",
      "Newcastle upon Tyne", "Newport", "Northampton", "Norwich", "Nottingham", "Oxford",
      "Peterborough", "Plymouth", "Portsmouth", "Preston", "Reading", "Sheffield", "Slough",
      "Southampton", "St Albans", "Stoke-on-Trent", "Sunderland", "Swansea", "Swindon",
      "Wakefield", "Warrington", "Watford", "Wolverhampton", "Worcester", "York",
    ],
  },
  {
    code: "FR",
    name: "France",
    cities: [
      "Aix-en-Provence", "Ajaccio", "Amiens", "Angers", "Annecy", "Antibes", "Argenteuil",
      "Aubervilliers", "Avignon", "Bayonne", "Besançon", "Béziers", "Bordeaux", "Boulogne-Billancourt",
      "Bourges", "Brest", "Caen", "Calais", "Cannes", "Chambéry", "Clermont-Ferrand", "Colmar",
      "Courbevoie", "Créteil", "Dijon", "Dunkirk", "Grenoble", "La Rochelle", "Le Havre",
      "Le Mans", "Lille", "Limoges", "Lyon", "Marseille", "Metz", "Montpellier", "Montreuil",
      "Mulhouse", "Nancy", "Nanterre", "Nantes", "Nice", "Nîmes", "Orléans", "Pantin",
      "Paris", "Pau", "Perpignan", "Poitiers", "Reims", "Rennes", "Roubaix", "Rouen",
      "Saint-Denis", "Saint-Étienne", "Strasbourg", "Toulon", "Toulouse", "Tourcoing",
      "Tours", "Troyes", "Valence", "Vélizy-Villacoublay", "Versailles", "Villeurbanne",
    ],
  },
  {
    code: "ES",
    name: "Spain",
    cities: [
      "A Coruña", "Albacete", "Alcalá de Henares", "Alcobendas", "Algeciras", "Alicante",
      "Almería", "Badajoz", "Badalona", "Barcelona", "Bilbao", "Burgos", "Cáceres", "Cádiz",
      "Cartagena", "Castellón de la Plana", "Córdoba", "Elche", "Fuenlabrada", "Getafe",
      "Gijón", "Girona", "Granada", "Huelva", "Jaén", "Jerez de la Frontera", "Las Palmas",
      "Leganés", "León", "Lleida", "Logroño", "Lugo", "Madrid", "Málaga", "Marbella",
      "Mataró", "Móstoles", "Murcia", "Ourense", "Oviedo", "Palma de Mallorca", "Pamplona",
      "Pontevedra", "Sabadell", "Salamanca", "San Sebastián", "Santa Cruz de Tenerife",
      "Santander", "Santiago de Compostela", "Seville", "Tarragona", "Terrassa", "Toledo",
      "Valencia", "Valladolid", "Vigo", "Vitoria-Gasteiz", "Zaragoza",
    ],
  },
  {
    code: "IT",
    name: "Italy",
    cities: [
      "Ancona", "Aosta", "Arezzo", "Bari", "Bergamo", "Bologna", "Bolzano", "Brescia",
      "Brindisi", "Cagliari", "Campobasso", "Caserta", "Catania", "Catanzaro", "Cesena",
      "Como", "Cosenza", "Cremona", "Ferrara", "Florence", "Foggia", "Forlì", "Genoa",
      "Grosseto", "L'Aquila", "La Spezia", "Latina", "Lecce", "Livorno", "Lucca", "Messina",
      "Milan", "Modena", "Monza", "Naples", "Novara", "Padua", "Palermo", "Parma", "Pavia",
      "Perugia", "Pesaro", "Pescara", "Piacenza", "Pisa", "Pistoia", "Potenza", "Prato",
      "Ravenna", "Reggio Calabria", "Reggio Emilia", "Rimini", "Rome", "Salerno", "Sassari",
      "Savona", "Siena", "Syracuse", "Taranto", "Terni", "Trento", "Treviso", "Trieste",
      "Turin", "Udine", "Varese", "Venice", "Verona", "Vicenza", "Viterbo",
    ],
  },
  {
    code: "CH",
    name: "Switzerland",
    cities: [
      "Aarau", "Baden", "Basel", "Bellinzona", "Bern", "Biel/Bienne", "Chur", "Dietikon",
      "Emmen", "Frauenfeld", "Fribourg", "Geneva", "Glattbrugg", "Kloten", "Köniz",
      "Kriens", "Lausanne", "Locarno", "Lucerne", "Lugano", "Lupfig", "Montreux",
      "Neuchâtel", "Nyon", "Olten", "Opfikon", "Rapperswil-Jona", "Schaffhausen", "Schlieren",
      "Sion", "Solothurn", "St. Gallen", "Thun", "Uster", "Vernier", "Winterthur", "Zug", "Zurich",
    ],
  },
  {
    code: "AT",
    name: "Austria",
    cities: [
      "Amstetten", "Baden", "Bregenz", "Dornbirn", "Eisenstadt", "Feldkirch", "Graz",
      "Hallein", "Innsbruck", "Kapfenberg", "Klagenfurt", "Klosterneuburg", "Krems",
      "Leoben", "Leonding", "Linz", "Lustenau", "Mödling", "Salzburg", "Schwechat",
      "St. Pölten", "Steyr", "Traun", "Vienna", "Villach", "Wels", "Wiener Neustadt", "Wolfsberg",
    ],
  },
  {
    code: "BE",
    name: "Belgium",
    cities: [
      "Aalst", "Antwerp", "Arlon", "Bruges", "Brussels", "Charleroi", "Diegem", "Genk",
      "Ghent", "Hasselt", "Kortrijk", "La Louvière", "Leuven", "Liège", "Mechelen", "Mons",
      "Mouscron", "Namur", "Nossegem", "Ostend", "Roeselare", "Seraing", "Sint-Niklaas",
      "Tournai", "Turnhout", "Verviers", "Vilvoorde", "Wavre", "Zaventem",
    ],
  },
  {
    code: "PL",
    name: "Poland",
    cities: [
      "Białystok", "Bielsko-Biała", "Bydgoszcz", "Bytom", "Chorzów", "Częstochowa",
      "Dąbrowa Górnicza", "Elbląg", "Gdańsk", "Gdynia", "Gliwice", "Gorzów Wielkopolski",
      "Grudziądz", "Kalisz", "Katowice", "Kielce", "Koszalin", "Kraków", "Legnica", "Lublin",
      "Łódź", "Nowy Sącz", "Olsztyn", "Opole", "Płock", "Poznań", "Radom", "Ruda Śląska",
      "Rybnik", "Rzeszów", "Siedlce", "Słupsk", "Sosnowiec", "Szczecin", "Tarnów", "Toruń",
      "Tychy", "Wałbrzych", "Warsaw", "Włocławek", "Wrocław", "Zabrze", "Zielona Góra",
    ],
  },
  {
    code: "SE",
    name: "Sweden",
    cities: [
      "Borlänge", "Borås", "Eskilstuna", "Falun", "Gävle", "Gothenburg", "Halmstad",
      "Helsingborg", "Jönköping", "Kalmar", "Karlskrona", "Karlstad", "Kista", "Kristianstad",
      "Linköping", "Luleå", "Lund", "Malmö", "Norrköping", "Nyköping", "Örebro", "Östersund",
      "Skellefteå", "Skövde", "Södertälje", "Solna", "Stockholm", "Sundsvall", "Trollhättan",
      "Umeå", "Uppsala", "Västerås", "Växjö", "Visby",
    ],
  },
  {
    code: "DK",
    name: "Denmark",
    cities: [
      "Aalborg", "Aarhus", "Ballerup", "Copenhagen", "Esbjerg", "Fredericia", "Frederiksberg",
      "Frederikshavn", "Glostrup", "Greve", "Helsingør", "Herning", "Hillerød", "Hjørring",
      "Holbæk", "Holstebro", "Horsens", "Kalundborg", "Køge", "Kolding", "Lyngby", "Næstved",
      "Odense", "Randers", "Ringsted", "Roskilde", "Silkeborg", "Skive", "Slagelse",
      "Sønderborg", "Svendborg", "Taastrup", "Vejle", "Viborg",
    ],
  },
  {
    code: "FI",
    name: "Finland",
    cities: [
      "Espoo", "Hamina", "Hämeenlinna", "Helsinki", "Hyvinkää", "Imatra", "Joensuu",
      "Jyväskylä", "Kajaani", "Kemi", "Kerava", "Kokkola", "Kotka", "Kouvola", "Kuopio",
      "Lahti", "Lappeenranta", "Lohja", "Mariehamn", "Mikkeli", "Nokia", "Oulu", "Pori",
      "Porvoo", "Rauma", "Rovaniemi", "Salo", "Savonlinna", "Seinäjoki", "Tampere",
      "Turku", "Vaasa", "Vantaa",
    ],
  },
  {
    code: "NO",
    name: "Norway",
    cities: [
      "Ålesund", "Alta", "Arendal", "Asker", "Bærum", "Bergen", "Bodø", "Drammen",
      "Fredrikstad", "Gjøvik", "Halden", "Hamar", "Harstad", "Haugesund", "Kongsberg",
      "Kristiansand", "Kristiansund", "Larvik", "Lillehammer", "Lillestrøm", "Mo i Rana",
      "Molde", "Moss", "Narvik", "Oslo", "Porsgrunn", "Sandefjord", "Sandnes", "Sarpsborg",
      "Skien", "Stavanger", "Tønsberg", "Tromsø", "Trondheim",
    ],
  },
  {
    code: "IE",
    name: "Ireland",
    cities: [
      "Athlone", "Blanchardstown", "Bray", "Carlow", "Cavan", "Clonmel", "Cork", "Drogheda",
      "Dublin", "Dundalk", "Ennis", "Galway", "Kilkenny", "Killarney", "Letterkenny",
      "Limerick", "Longford", "Mullingar", "Naas", "Navan", "Newbridge", "Portlaoise",
      "Sligo", "Swords", "Tallaght", "Tralee", "Tullamore", "Waterford", "Wexford", "Wicklow",
    ],
  },
  {
    code: "PT",
    name: "Portugal",
    cities: [
      "Almada", "Amadora", "Aveiro", "Barcelos", "Beja", "Braga", "Bragança", "Cascais",
      "Castelo Branco", "Coimbra", "Covilhã", "Évora", "Faro", "Figueira da Foz", "Funchal",
      "Guarda", "Guimarães", "Leiria", "Lisbon", "Loures", "Maia", "Matosinhos", "Odivelas",
      "Oeiras", "Ponta Delgada", "Portimão", "Porto", "Santarém", "Seixal", "Setúbal",
      "Sines", "Sintra", "Viana do Castelo", "Vila Nova de Gaia", "Vila Real", "Viseu",
    ],
  },
  {
    code: "CZ",
    name: "Czechia",
    cities: [
      "Brno", "České Budějovice", "Chomutov", "Děčín", "Frýdek-Místek", "Havířov",
      "Hradec Králové", "Jablonec nad Nisou", "Jihlava", "Karlovy Vary", "Karviná", "Kladno",
      "Liberec", "Mladá Boleslav", "Most", "Olomouc", "Opava", "Ostrava", "Pardubice",
      "Plzeň", "Prague", "Prostějov", "Přerov", "Teplice", "Třebíč", "Ústí nad Labem", "Zlín",
    ],
  },
  {
    code: "SK",
    name: "Slovakia",
    cities: [
      "Banská Bystrica", "Bardejov", "Bratislava", "Dunajská Streda", "Humenné", "Komárno",
      "Košice", "Levice", "Liptovský Mikuláš", "Lučenec", "Martin", "Michalovce", "Nitra",
      "Nové Zámky", "Piešťany", "Poprad", "Považská Bystrica", "Prešov", "Prievidza",
      "Ružomberok", "Spišská Nová Ves", "Trenčín", "Trnava", "Zvolen", "Žilina",
    ],
  },
  {
    code: "HU",
    name: "Hungary",
    cities: [
      "Baja", "Békéscsaba", "Budapest", "Debrecen", "Dunaújváros", "Eger", "Érd", "Esztergom",
      "Győr", "Hódmezővásárhely", "Kaposvár", "Kecskemét", "Miskolc", "Nagykanizsa",
      "Nyíregyháza", "Pécs", "Salgótarján", "Sopron", "Szeged", "Székesfehérvár", "Szekszárd",
      "Szolnok", "Szombathely", "Tatabánya", "Vác", "Veszprém", "Zalaegerszeg",
    ],
  },
  {
    code: "RO",
    name: "Romania",
    cities: [
      "Alba Iulia", "Alexandria", "Arad", "Bacău", "Baia Mare", "Bistrița", "Botoșani",
      "Brăila", "Brașov", "Bucharest", "Buzău", "Călărași", "Cluj-Napoca", "Constanța",
      "Craiova", "Deva", "Drobeta-Turnu Severin", "Focșani", "Galați", "Giurgiu", "Iași",
      "Miercurea Ciuc", "Oradea", "Piatra Neamț", "Pitești", "Ploiești", "Râmnicu Vâlcea",
      "Reșița", "Satu Mare", "Sfântu Gheorghe", "Sibiu", "Slatina", "Slobozia", "Suceava",
      "Târgoviște", "Târgu Jiu", "Târgu Mureș", "Timișoara", "Tulcea", "Vaslui", "Zalău",
    ],
  },
  {
    code: "BG",
    name: "Bulgaria",
    cities: [
      "Asenovgrad", "Blagoevgrad", "Burgas", "Dobrich", "Gabrovo", "Haskovo", "Kardzhali",
      "Kazanlak", "Kyustendil", "Lovech", "Montana", "Pazardzhik", "Pernik", "Pleven",
      "Plovdiv", "Razgrad", "Ruse", "Shumen", "Silistra", "Sliven", "Smolyan", "Sofia",
      "Stara Zagora", "Targovishte", "Varna", "Veliko Tarnovo", "Vidin", "Vratsa", "Yambol",
    ],
  },
  {
    code: "GR",
    name: "Greece",
    cities: [
      "Agrinio", "Alexandroupoli", "Athens", "Chalkida", "Chania", "Corfu", "Corinth",
      "Drama", "Heraklion", "Ioannina", "Kalamata", "Katerini", "Kavala", "Komotini",
      "Kozani", "Lamia", "Larissa", "Mytilene", "Patras", "Piraeus", "Rethymno", "Rhodes",
      "Serres", "Thessaloniki", "Trikala", "Tripoli", "Veria", "Volos", "Xanthi",
    ],
  },
  {
    code: "HR",
    name: "Croatia",
    cities: [
      "Bjelovar", "Čakovec", "Dubrovnik", "Đakovo", "Karlovac", "Koprivnica", "Krapina",
      "Kutina", "Makarska", "Metković", "Osijek", "Poreč", "Požega", "Pula", "Rijeka",
      "Rovinj", "Samobor", "Šibenik", "Sinj", "Sisak", "Slavonski Brod", "Solin", "Split",
      "Trogir", "Umag", "Varaždin", "Velika Gorica", "Vinkovci", "Virovitica", "Vukovar",
      "Zadar", "Zagreb", "Zaprešić",
    ],
  },
  {
    code: "SI",
    name: "Slovenia",
    cities: [
      "Ajdovščina", "Bled", "Brežice", "Celje", "Domžale", "Izola", "Jesenice", "Kamnik",
      "Koper", "Kranj", "Krško", "Ljubljana", "Maribor", "Murska Sobota", "Nova Gorica",
      "Novo Mesto", "Piran", "Postojna", "Ptuj", "Škofja Loka", "Slovenj Gradec",
      "Slovenska Bistrica", "Trbovlje", "Velenje",
    ],
  },
  {
    code: "RS",
    name: "Serbia",
    cities: [
      "Belgrade", "Bor", "Čačak", "Jagodina", "Kikinda", "Kragujevac", "Kraljevo", "Kruševac",
      "Leskovac", "Loznica", "Niš", "Novi Pazar", "Novi Sad", "Pančevo", "Pirot", "Požarevac",
      "Prokuplje", "Šabac", "Smederevo", "Sombor", "Sremska Mitrovica", "Subotica", "Užice",
      "Valjevo", "Vranje", "Vršac", "Zaječar", "Zrenjanin",
    ],
  },
  {
    code: "BA",
    name: "Bosnia and Herzegovina",
    cities: [
      "Banja Luka", "Bihać", "Bijeljina", "Brčko", "Cazin", "Čapljina", "Doboj", "Goražde",
      "Gračanica", "Gradačac", "Gradiška", "Konjic", "Livno", "Mostar", "Neum", "Prijedor",
      "Sarajevo", "Široki Brijeg", "Travnik", "Trebinje", "Tuzla", "Visoko", "Zenica", "Zvornik",
    ],
  },
  {
    code: "AL",
    name: "Albania",
    cities: [
      "Berat", "Durrës", "Elbasan", "Fier", "Gjirokastër", "Kamëz", "Kavajë", "Korçë",
      "Krujë", "Kukës", "Lezhë", "Lushnjë", "Peshkopi", "Pogradec", "Sarandë", "Shkodër",
      "Tirana", "Vlorë",
    ],
  },
  {
    code: "EE",
    name: "Estonia",
    cities: [
      "Haapsalu", "Jõgeva", "Jõhvi", "Keila", "Kohtla-Järve", "Kuressaare", "Maardu",
      "Narva", "Paide", "Pärnu", "Põlva", "Rakvere", "Rapla", "Sillamäe", "Tallinn",
      "Tartu", "Valga", "Viljandi", "Võru",
    ],
  },
  {
    code: "LV",
    name: "Latvia",
    cities: [
      "Cēsis", "Daugavpils", "Jēkabpils", "Jelgava", "Jūrmala", "Kuldīga", "Liepāja",
      "Madona", "Ogre", "Rēzekne", "Riga", "Salaspils", "Sigulda", "Talsi", "Tukums",
      "Valmiera", "Ventspils",
    ],
  },
  {
    code: "LT",
    name: "Lithuania",
    cities: [
      "Alytus", "Druskininkai", "Jonava", "Kaunas", "Kėdainiai", "Klaipėda", "Kretinga",
      "Marijampolė", "Mažeikiai", "Palanga", "Panevėžys", "Plungė", "Šiauliai", "Tauragė",
      "Telšiai", "Ukmergė", "Utena", "Vilnius", "Visaginas",
    ],
  },
  {
    code: "IS",
    name: "Iceland",
    cities: [
      "Akranes", "Akureyri", "Egilsstaðir", "Garðabær", "Hafnarfjörður", "Húsavík",
      "Ísafjörður", "Keflavík", "Kópavogur", "Mosfellsbær", "Reykjanesbær", "Reykjavík",
      "Selfoss", "Seltjarnarnes", "Vestmannaeyjar",
    ],
  },
  {
    code: "LU",
    name: "Luxembourg",
    cities: [
      "Bettembourg", "Bissen", "Contern", "Diekirch", "Differdange", "Dudelange", "Echternach",
      "Esch-sur-Alzette", "Ettelbruck", "Grevenmacher", "Hesperange", "Kayl", "Luxembourg City",
      "Mamer", "Mersch", "Pétange", "Remich", "Sanem", "Schifflange", "Strassen", "Wiltz",
    ],
  },
  {
    code: "MT",
    name: "Malta",
    cities: [
      "Attard", "Birkirkara", "Birżebbuġa", "Cospicua", "Fgura", "Floriana", "Gżira",
      "Ħamrun", "Marsaskala", "Mellieħa", "Mosta", "Msida", "Naxxar", "Paola", "Qormi",
      "Rabat", "San Ġwann", "Sliema", "St. Julian's", "St. Paul's Bay", "Swieqi", "Valletta",
      "Victoria (Gozo)", "Żabbar", "Żebbuġ", "Żejtun", "Żurrieq",
    ],
  },
  {
    code: "UA",
    name: "Ukraine",
    cities: [
      "Bila Tserkva", "Cherkasy", "Chernihiv", "Chernivtsi", "Dnipro", "Donetsk",
      "Ivano-Frankivsk", "Kamianets-Podilskyi", "Kamianske", "Kharkiv", "Kherson",
      "Khmelnytskyi", "Kremenchuk", "Kropyvnytskyi", "Kryvyi Rih", "Kyiv", "Luhansk",
      "Lutsk", "Lviv", "Mariupol", "Melitopol", "Mykolaiv", "Nikopol", "Odesa", "Poltava",
      "Rivne", "Sevastopol", "Simferopol", "Sumy", "Ternopil", "Uzhhorod", "Vinnytsia",
      "Zaporizhzhia", "Zhytomyr",
    ],
  },
  {
    code: "CY",
    name: "Cyprus",
    cities: [
      "Ayia Napa", "Famagusta", "Kyrenia", "Larnaca", "Limassol", "Morphou", "Nicosia",
      "Paphos", "Paralimni", "Polis", "Strovolos",
    ],
  },
  {
    code: "MD",
    name: "Moldova",
    cities: [
      "Bălți", "Bender", "Cahul", "Chișinău", "Comrat", "Edineț", "Hîncești", "Orhei",
      "Rîbnița", "Soroca", "Strășeni", "Tiraspol", "Ungheni",
    ],
  },
  {
    code: "ME",
    name: "Montenegro",
    cities: [
      "Bar", "Berane", "Bijelo Polje", "Budva", "Cetinje", "Herceg Novi", "Kotor",
      "Nikšić", "Pljevlja", "Podgorica", "Rožaje", "Tivat", "Ulcinj",
    ],
  },
  {
    code: "MK",
    name: "North Macedonia",
    cities: [
      "Bitola", "Gevgelija", "Gostivar", "Kavadarci", "Kičevo", "Kočani", "Kumanovo",
      "Ohrid", "Prilep", "Skopje", "Štip", "Struga", "Strumica", "Tetovo", "Veles",
    ],
  },
  {
    code: "XK",
    name: "Kosovo",
    cities: [
      "Ferizaj", "Gjakova", "Gjilan", "Mitrovica", "Peja", "Podujeva", "Pristina", "Prizren", "Vushtrri",
    ],
  },
  {
    code: "GE",
    name: "Georgia",
    cities: [
      "Akhaltsikhe", "Batumi", "Gori", "Kobuleti", "Kutaisi", "Marneuli", "Poti", "Rustavi",
      "Senaki", "Tbilisi", "Telavi", "Zestafoni", "Zugdidi",
    ],
  },
  {
    code: "AZ",
    name: "Azerbaijan",
    cities: [
      "Aghdam", "Baku", "Barda", "Ganja", "Khachmaz", "Lankaran", "Mingachevir", "Nakhchivan",
      "Quba", "Shaki", "Shamakhi", "Shirvan", "Sumqayit", "Yevlakh",
    ],
  },
  {
    code: "TR",
    name: "Türkiye",
    cities: [
      "Adana", "Adıyaman", "Afyonkarahisar", "Ağrı", "Aksaray", "Amasya", "Ankara", "Antalya",
      "Ardahan", "Artvin", "Aydın", "Balıkesir", "Bartın", "Batman", "Bayburt", "Bilecik",
      "Bingöl", "Bitlis", "Bolu", "Burdur", "Bursa", "Çanakkale", "Çankırı", "Çorum",
      "Denizli", "Diyarbakır", "Düzce", "Edirne", "Elazığ", "Erzincan", "Erzurum", "Eskişehir",
      "Gaziantep", "Giresun", "Gümüşhane", "Hakkari", "Hatay", "Iğdır", "Isparta", "İstanbul",
      "İzmir", "Kahramanmaraş", "Karabük", "Karaman", "Kars", "Kastamonu", "Kayseri", "Kilis",
      "Kırıkkale", "Kırklareli", "Kırşehir", "Kocaeli", "Konya", "Kütahya", "Malatya", "Manisa",
      "Mardin", "Mersin", "Muğla", "Muş", "Nevşehir", "Niğde", "Ordu", "Osmaniye", "Rize",
      "Sakarya", "Samsun", "Şanlıurfa", "Siirt", "Sinop", "Şırnak", "Sivas", "Tekirdağ",
      "Tokat", "Trabzon", "Tunceli", "Uşak", "Van", "Yalova", "Yozgat", "Zonguldak",
    ],
  },
  {
    code: "US",
    name: "United States",
    cities: [
      "Albuquerque", "Ashburn", "Atlanta", "Austin", "Baltimore", "Boston", "Charlotte",
      "Chicago", "Cincinnati", "Cleveland", "Columbus", "Dallas", "Denver", "Detroit",
      "El Paso", "Fort Worth", "Hillsboro", "Honolulu", "Houston", "Indianapolis", "Jacksonville",
      "Kansas City", "Las Vegas", "Los Angeles", "Louisville", "Memphis", "Miami", "Milwaukee",
      "Minneapolis", "Nashville", "New Orleans", "New York", "Newark", "Oklahoma City", "Omaha",
      "Orlando", "Palo Alto", "Philadelphia", "Phoenix", "Pittsburgh", "Portland", "Raleigh",
      "Reston", "Richmond", "Sacramento", "Salt Lake City", "San Antonio", "San Diego",
      "San Francisco", "San Jose", "Santa Clara", "Seattle", "Secaucus", "St. Louis",
      "Tampa", "Virginia Beach", "Washington, D.C.",
    ],
  },
  {
    code: "CA",
    name: "Canada",
    cities: [
      "Brampton", "Burnaby", "Calgary", "Edmonton", "Gatineau", "Halifax", "Hamilton",
      "Kelowna", "Kitchener", "Laval", "London", "Markham", "Mississauga", "Montreal",
      "Ottawa", "Quebec City", "Regina", "Richmond", "Saskatoon", "Surrey", "Toronto",
      "Vancouver", "Victoria", "Waterloo", "Windsor", "Winnipeg",
    ],
  },
  {
    code: "AE",
    name: "United Arab Emirates",
    cities: [
      "Abu Dhabi", "Ajman", "Al Ain", "Dubai", "Fujairah", "Khor Fakkan", "Ras Al Khaimah",
      "Sharjah", "Umm Al Quwain",
    ],
  },
  {
    code: "SG",
    name: "Singapore",
    cities: ["Central Singapore", "Jurong", "Loyang", "Singapore", "Tampines", "Tuas", "Woodlands"],
  },
  {
    code: "JP",
    name: "Japan",
    cities: [
      "Chiba", "Fukuoka", "Hamamatsu", "Hiroshima", "Inzai", "Kawasaki", "Kitakyushu", "Kobe",
      "Kumamoto", "Kyoto", "Nagoya", "Naha", "Niigata", "Okayama", "Osaka", "Saitama",
      "Sakai", "Sapporo", "Sendai", "Shizuoka", "Tokyo", "Yokohama",
    ],
  },
  {
    code: "AU",
    name: "Australia",
    cities: [
      "Adelaide", "Brisbane", "Cairns", "Canberra", "Darwin", "Geelong", "Gold Coast",
      "Hobart", "Melbourne", "Newcastle", "Perth", "Sunshine Coast", "Sydney", "Townsville", "Wollongong",
    ],
  },
  {
    code: "BR",
    name: "Brazil",
    cities: [
      "Belém", "Belo Horizonte", "Brasília", "Campinas", "Curitiba", "Florianópolis",
      "Fortaleza", "Goiânia", "Guarulhos", "João Pessoa", "Maceió", "Manaus", "Natal",
      "Porto Alegre", "Recife", "Rio de Janeiro", "Salvador", "São José dos Campos",
      "São Luís", "São Paulo", "Teresina", "Vitória",
    ],
  },
];

export function getCitiesForCountry(countryCode) {
  const found = COUNTRIES.find((c) => c.code === countryCode);
  return found ? found.cities : [];
}
