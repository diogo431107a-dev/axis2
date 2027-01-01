// City, place|latitude|longitude, biggest first: 200,000 people or more worldwide, 20,000 or more in Brazil.
// Source: GeoNames (CC BY 4.0). Keep the credit, also on the page.

export interface City {
  name: string;
  lat: number;
  lon: number;
}

const ROWS = `Shanghai, China|31.22|121.46
Istanbul, Türkiye|41.01|28.95
Buenos Aires, Argentina|-34.61|-58.38
Mumbai, India|19.07|72.88
Mexico City, Mexico|19.43|-99.13
Beijing, China|39.91|116.40
Karachi, Pakistan|24.86|67.01
Tianjin, China|39.14|117.18
Guangzhou, China|23.12|113.25
Delhi, India|28.65|77.23
Moscow, Russia|55.75|37.62
Shenzhen, China|22.55|114.07
Dhaka, Bangladesh|23.71|90.41
Seoul, South Korea|37.57|126.98
São Paulo, SP, Brazil|-23.55|-46.64
Wuhan, China|30.58|114.27
Lagos, Nigeria|6.45|3.39
Jakarta, Indonesia|-6.21|106.85
Tokyo, Japan|35.69|139.69
New York City, NY, USA|40.71|-74.01
Dongguan, China|23.02|113.75
Taipei, Taiwan|25.05|121.53
Kinshasa, Congo - Kinshasa|-4.33|15.31
Lima, Peru|-12.04|-77.03
Cairo, Egypt|30.06|31.25
Bogotá, Colombia|4.61|-74.08
London, United Kingdom|51.51|-0.13
Chongqing, China|29.56|106.55
Chengdu, China|30.67|104.07
Baghdad, Iraq|33.34|44.40
Nanjing, China|32.06|118.78
Tehran, Iran|35.69|51.42
Nanchong, China|30.80|106.08
Hong Kong, Hong Kong SAR China|22.28|114.17
Xi’an, China|34.26|108.93
Lahore, Pakistan|31.56|74.35
Shenyang, China|41.79|123.43
Hangzhou, China|30.29|120.16
Rio de Janeiro, RJ, Brazil|-22.91|-43.18
Harbin, China|45.75|126.65
Tai’an, China|36.19|117.12
Suzhou, China|31.30|120.60
Shantou, China|23.37|116.71
Bangkok, Thailand|13.75|100.50
Bengaluru, India|12.97|77.59
Saint Petersburg, Russia|59.94|30.31
Santiago, Chile|-33.46|-70.65
Kolkata, India|22.56|88.36
Sydney, Australia|-33.87|151.21
Yangon, Myanmar (Burma)|16.81|96.16
Jinan, China|36.67|117.00
Chennai, India|13.09|80.28
Zhengzhou, China|34.76|113.65
Melbourne, Australia|-37.81|144.96
Riyadh, Saudi Arabia|24.69|46.72
Changchun, China|43.88|125.32
Dalian, China|38.91|121.60
Los Angeles, CA, USA|34.05|-118.24
Chittagong, Bangladesh|22.34|91.83
Kunming, China|25.04|102.72
Alexandria, Egypt|31.20|29.92
Ahmedabad, India|23.03|72.59
Qingdao, China|36.06|120.38
Busan, South Korea|35.10|129.03
Abidjan, Côte d’Ivoire|5.35|-4.00
Kano, Nigeria|12.00|8.52
Foshan, China|23.03|113.13
Hyderabad, India|17.38|78.46
Puyang, China|29.46|119.89
Yokohama, Japan|35.43|139.65
Ibadan, Nigeria|7.38|3.91
Singapore, Singapore|1.29|103.85
Wuxi, China|31.57|120.29
Xiamen, China|24.48|118.08
Ankara, Türkiye|39.92|32.85
Tianshui, China|34.58|105.74
Ningbo, China|29.88|121.55
Ho Chi Minh City, Vietnam|10.82|106.63
Shiyan, China|32.65|110.78
Cape Town, South Africa|-33.93|18.42
Taiyuan, China|37.87|112.56
Berlin, Germany|52.52|13.41
Tangshan, China|39.63|118.18
Hefei, China|31.86|117.28
Madrid, Spain|40.42|-3.70
Pyongyang, North Korea|39.03|125.75
Casablanca, Morocco|33.59|-7.61
Zibo, China|36.79|118.06
Zhongshan, China|21.32|110.57
Durban, South Africa|-29.86|31.03
Changsha, China|28.20|112.97
Kabul, Afghanistan|34.53|69.17
Ürümqi, China|43.80|87.60
Caracas, Venezuela|10.49|-66.88
Dubai, United Arab Emirates|25.08|55.31
Pune, India|18.52|73.86
Sūrat, India|21.20|72.83
Jeddah, Saudi Arabia|21.49|39.19
Shijiazhuang, China|38.04|114.48
Kanpur, India|26.47|80.35
Kyiv, Ukraine|50.45|30.52
Luanda, Angola|-8.84|13.23
Quezon City, Philippines|14.65|121.05
Addis Ababa, Ethiopia|9.02|38.75
Nairobi, Kenya|-1.28|36.82
Chicago, IL, USA|41.85|-87.65
Salvador, BA, Brazil|-12.97|-38.51
Jaipur, India|26.92|75.79
Dar es Salaam, Tanzania|-6.82|39.27
Lanzhou, China|36.06|103.84
Incheon, South Korea|37.46|126.71
Yunfu, China|22.93|112.04
Toronto, Canada|43.70|-79.42
Basrah, Iraq|30.51|47.78
Osaka, Japan|34.69|135.50
Mogadishu, Somalia|2.04|45.34
Daegu, South Korea|35.87|128.59
Faisalabad, Pakistan|31.42|73.09
İzmir, Türkiye|38.41|27.14
Dakar, Senegal|14.69|-17.44
Lucknow, India|26.84|80.92
Giza, Egypt|30.01|31.21
Fortaleza, CE, Brazil|-3.72|-38.54
Cali, Colombia|3.44|-76.52
Surabaya, Indonesia|-7.25|112.75
Belo Horizonte, MG, Brazil|-19.92|-43.94
Nanchang, China|28.68|115.85
Rome, Italy|41.89|12.51
Mashhad, Iran|36.32|59.57
Brooklyn, NY, USA|40.65|-73.95
Houston, TX, USA|29.76|-95.36
Queens, NY, USA|40.68|-73.84
Nagpur, India|21.15|79.08
Maracaibo, Venezuela|10.67|-71.61
Brasília, DF, Brazil|-15.78|-47.93
Santo Domingo, Dominican Republic|18.47|-69.89
Nagoya, Japan|35.18|136.91
Brisbane, Australia|-27.47|153.03
Havana, Cuba|23.13|-82.38
Paris, France|48.85|2.35
Johannesburg, South Africa|-26.20|28.04
Kowloon, Hong Kong SAR China|22.32|114.18
Almaty, Kazakhstan|43.26|76.93
Dadonghai, China|18.22|109.51
Medellín, Colombia|6.25|-75.56
Tashkent, Uzbekistan|41.26|69.22
Algiers, Algeria|36.73|3.09
Khartoum, Sudan|15.55|32.53
Accra, Ghana|5.56|-0.20
Guayaquil, Ecuador|-2.20|-79.89
Ordos, China|39.61|109.78
Sanaa, Yemen|15.35|44.21
Beirut, Lebanon|33.89|35.50
Perth, Australia|-31.95|115.86
Sapporo, Japan|43.07|141.35
Jilin, China|43.85|126.56
Bucharest, Romania|44.43|26.11
Camayenne, Guinea|9.54|-13.69
Indore, India|22.72|75.83
Iztapalapa, Mexico|19.36|-99.06
Conakry, Guinea|9.54|-13.68
Bayan Nur, China|40.74|107.39
Maracay, Venezuela|10.24|-67.59
Medan, Indonesia|3.58|98.67
Rawalpindi, Pakistan|33.60|73.05
Minsk, Belarus|53.90|27.57
Budapest, Hungary|47.50|19.04
Mosul, Iraq|36.34|43.12
Hamburg, Germany|53.55|9.99
Curitiba, PR, Brazil|-25.43|-49.27
Warsaw, Poland|52.23|21.01
Bandung, Indonesia|-6.92|107.61
Soweto, South Africa|-26.27|27.86
Vienna, Austria|48.21|16.37
Rabat, Morocco|34.01|-6.83
Ecatepec de Morelos, Mexico|19.60|-99.06
Barcelona, Spain|41.39|2.16
Pretoria, South Africa|-25.74|28.19
Aleppo, Syria|36.20|37.16
Montréal, Canada|45.51|-73.59
Kunshan, China|31.38|120.95
Manila, Philippines|14.60|120.98
Patna, India|25.59|85.14
Bhopal, India|23.25|77.40
Manaus, AM, Brazil|-3.10|-60.02
Xinyang, China|32.12|114.07
Kaduna, Nigeria|10.53|7.44
Phnom Penh, Cambodia|11.56|104.92
Damascus, Syria|33.51|36.29
Philadelphia, PA, USA|39.95|-75.16
Phoenix, AZ, USA|33.45|-112.07
Isfahan, Iran|32.65|51.67
Ludhiāna, India|30.91|75.85
Harare, Zimbabwe|-17.83|31.05
Kobe, Japan|34.69|135.18
Bekasi, Indonesia|-6.23|106.99
Kaohsiung, Taiwan|22.62|120.31
Stockholm, Sweden|59.33|18.07
Caloocan City, Philippines|14.65|120.97
Guadalajara, Mexico|20.67|-103.39
Manhattan, NY, USA|40.78|-73.97
Asunción, Paraguay|-25.29|-57.65
Recife, PE, Brazil|-8.05|-34.88
Daejeon, South Korea|36.35|127.38
San Antonio, TX, USA|29.42|-98.49
Kumasi, Ghana|6.69|-1.62
Kota Bharu, Malaysia|6.12|102.24
Kyoto, Japan|35.02|135.75
Kuala Lumpur, Malaysia|3.14|101.69
Karaj, Iran|35.83|50.99
Kathmandu, Nepal|27.70|85.32
Palembang, Indonesia|-2.92|104.75
Multan, Pakistan|30.20|71.48
Tirunelveli, India|8.73|77.68
Puebla, Mexico|19.04|-98.20
Hanoi, Vietnam|21.02|105.84
Kharkiv, Ukraine|49.98|36.25
Agra, India|27.18|78.02
Córdoba, Argentina|-31.41|-64.18
Tabriz, Iran|38.08|46.29
Novosibirsk, Russia|55.04|82.93
Gwangju, South Korea|35.15|126.92
Bursa, Türkiye|40.20|29.06
Vadodara, India|22.30|73.21
Belém, PA, Brazil|-1.46|-48.50
Fushun, China|41.89|123.94
Quito, Ecuador|-0.23|-78.52
San Diego, CA, USA|32.72|-117.16
Fukuoka, Japan|33.60|130.42
Antananarivo, Madagascar|-18.91|47.54
Luoyang, China|34.68|112.45
Hyderabad, Pakistan|25.39|68.37
The Bronx, NY, USA|40.85|-73.87
Valencia, Venezuela|10.16|-68.01
Gujranwala, Pakistan|32.16|74.19
Barranquilla, Colombia|10.97|-74.78
Guankou, China|28.16|113.63
Lubumbashi, Congo - Kinshasa|-11.66|27.48
Porto Alegre, RS, Brazil|-30.03|-51.23
Tangerang, Indonesia|-6.18|106.63
Najafgarh, India|28.61|76.98
Santa Cruz de la Sierra, Bolivia|-17.79|-63.18
Handan, China|36.60|114.47
Kampala, Uganda|0.32|32.58
Yekaterinburg, Russia|56.85|60.61
Khulna, Bangladesh|22.81|89.56
Douala, Cameroon|4.05|9.70
Gorakhpur, India|29.45|75.67
Sharjah, United Arab Emirates|25.34|55.41
Mecca, Saudi Arabia|21.43|39.83
Makassar, Indonesia|-5.15|119.43
Juárez, Mexico|31.72|-106.46
Kawasaki, Japan|35.52|139.72
South Tangerang, Indonesia|-6.29|106.72
Baotou, China|40.58|110.02
Tijuana, Mexico|32.50|-117.00
Dallas, TX, USA|32.78|-96.81
Medina, Saudi Arabia|24.47|39.61
Yaoundé, Cameroon|3.87|11.52
Bamako, Mali|12.65|-8.00
Nashik, India|20.00|73.79
Semarang, Indonesia|-6.99|110.42
Brazzaville, Congo - Brazzaville|-4.27|15.28
Pimpri, India|18.62|73.81
Nizhniy Novgorod, Russia|56.33|44.00
Amman, Jordan|31.96|35.95
Budta, Philippines|7.20|124.44
Belgrade, Serbia|44.80|20.47
Montevideo, Uruguay|-34.90|-56.19
Lusaka, Zambia|-15.41|28.29
Xuchang, China|34.03|113.86
Kalyān, India|19.24|73.14
Thāne, India|19.20|72.96
Munich, Germany|48.14|11.58
Shiraz, Iran|29.61|52.53
Adana, Türkiye|36.99|35.33
Suwon, South Korea|37.29|127.01
León de los Aldama, Mexico|21.13|-101.67
Milan, Italy|45.46|9.19
Port-au-Prince, Haiti|18.54|-72.34
Adelaide, Australia|-34.93|138.60
Meerut, India|28.98|77.71
Nowrangapur, India|19.23|82.55
Faridabad, India|28.41|77.31
Peshawar, Pakistan|34.01|71.58
Davao, Philippines|7.07|125.61
Mandalay, Myanmar (Burma)|21.97|96.08
Yueyang, China|29.37|113.09
Santiago de los Caballeros, Dominican Republic|19.45|-70.70
Omdurman, Sudan|15.64|32.48
Anshan, China|41.12|122.99
Tongshan, China|34.18|117.16
Ghāziābād, India|28.67|77.44
Depok, Indonesia|-6.40|106.82
Saitama, Japan|35.91|139.66
Dombivli, India|19.22|73.08
Maputo, Mozambique|-25.97|32.58
Gustavo Adolfo Madero, Mexico|19.49|-99.11
Fuzhou, China|26.06|119.31
Rājkot, India|22.29|70.79
Rosario, Argentina|-32.95|-60.64
Guiyang, China|26.58|106.72
Goiânia, GO, Brazil|-16.68|-49.25
Guarulhos, SP, Brazil|-23.46|-46.53
Prague, Czechia|50.09|14.42
Varanasi, India|25.32|83.01
Batam, Indonesia|1.15|104.02
Copenhagen, Denmark|55.68|12.57
Sofia, Bulgaria|42.70|23.32
Tripoli, Libya|32.89|13.19
Port Harcourt, Nigeria|4.78|7.01
Hiroshima, Japan|34.40|132.45
Zapopan, Mexico|20.72|-103.38
Lijiang, China|26.87|100.22
Monterrey, Mexico|25.68|-100.32
Samara, Russia|53.20|50.15
Omsk, Russia|54.99|73.37
Benin City, Nigeria|6.34|5.63
Malingao, Philippines|7.16|124.47
Baku, Azerbaijan|40.38|49.89
Maiduguri, Nigeria|11.85|13.16
Kazan, Russia|55.79|49.12
Ciudad Nezahualcoyotl, Mexico|19.40|-99.01
Yerevan, Armenia|40.18|44.51
Amritsar, India|31.62|74.88
Ouagadougou, Burkina Faso|12.37|-1.53
Yono, Japan|35.88|139.63
Rostov-na-Donu, Russia|47.23|39.72
Allahābād, India|25.44|81.84
Goyang-si, South Korea|37.66|126.83
Gaziantep, Türkiye|37.06|37.38
Visakhapatnam, India|17.68|83.20
Sendai, Japan|38.27|140.87
Chelyabinsk, Russia|55.15|61.43
Datong, China|40.09|113.29
Tbilisi, Georgia|41.69|44.83
Changshu City, China|31.65|120.74
Taichung, Taiwan|24.15|120.68
Xianyang, China|34.34|108.70
Ufa, Russia|54.74|55.97
Dnipro, Ukraine|48.46|35.04
Seongnam-si, South Korea|37.44|127.14
Campinas, SP, Brazil|-22.91|-47.06
Jabalpur, India|23.17|79.95
Hāora, India|22.58|88.32
Huainan, China|32.63|117.00
San Jose, CA, USA|37.34|-121.89
Donetsk, Ukraine|48.02|37.80
Dublin, Ireland|53.33|-6.25
Calgary, Canada|51.05|-114.09
Brussels, Belgium|50.85|4.35
Aurangabad, India|19.88|75.34
Volgograd, Russia|48.72|44.50
Nova Iguaçu, RJ, Brazil|-22.76|-43.45
Jieyang, China|23.54|116.37
Odessa, Ukraine|46.48|30.73
Zhu Cheng City, China|36.00|119.40
Kitakyushu, Japan|33.85|130.85
Solāpur, India|17.67|75.91
Baoding, China|38.85|115.49
Guatemala City, Guatemala|14.64|-90.51
Benxi, China|41.29|123.77
Birmingham, United Kingdom|52.48|-1.90
Perm, Russia|58.01|56.25
Srinagar, India|34.09|74.81
Zaria, Nigeria|11.11|7.72
Managua, Nicaragua|12.13|-86.25
Port Elizabeth, South Africa|-33.96|25.61
Fès, Morocco|34.03|-5.00
Köln, Germany|50.93|6.95
Ulsan, South Korea|35.54|129.32
Chandigarh, India|30.74|76.79
Coimbatore, India|11.01|76.97
Naples, Italy|40.85|14.27
Maceió, AL, Brazil|-9.67|-35.74
Cartagena, Colombia|10.40|-75.51
Changzhou, China|31.77|119.95
Sulţānah, Saudi Arabia|24.49|39.59
Monrovia, Liberia|6.30|-10.80
Kingston, Jamaica|18.00|-76.79
Erbil, Iraq|36.18|44.01
Austin, TX, USA|30.27|-97.74
Krasnoyarsk, Russia|56.02|92.87
Nay Pyi Taw, Myanmar (Burma)|19.75|96.13
Jodhpur, India|26.27|73.01
Chiba, Japan|35.60|140.12
São Luís, MA, Brazil|-2.53|-44.30
Madurai, India|9.92|78.12
Sale, Morocco|34.05|-6.80
Huaibei, China|33.97|116.79
Cochabamba, Bolivia|-17.39|-66.16
Abobo, Côte d’Ivoire|5.42|-4.02
Kaifeng, China|34.80|114.31
Abū Ghurayb, Iraq|33.31|44.18
Qom, Iran|34.64|50.88
Bishkek, Kyrgyzstan|42.87|74.59
Guwahati, India|26.18|91.75
Aba, Nigeria|5.11|7.37
Pingdingshan, China|33.74|113.30
Gwalior, India|26.23|78.17
Qiqihar, China|47.34|123.96
Klang, Malaysia|3.04|101.44
Mendoza, Argentina|-32.89|-68.83
Konya, Türkiye|37.87|32.48
Mbuji-Mayi, Congo - Kinshasa|-6.14|23.59
Vijayawada, India|16.51|80.65
Pikine, Senegal|14.76|-17.39
Turin, Italy|45.07|7.69
Mysore, India|12.30|76.64
Jacksonville, FL, USA|30.33|-81.66
Wenzhou, China|28.00|120.67
San Francisco, CA, USA|37.77|-122.42
Liverpool, United Kingdom|53.41|-2.98
Saratov, Russia|51.54|46.01
Tegucigalpa, Honduras|14.08|-87.21
Bucheon-si, South Korea|37.50|126.78
Columbus, OH, USA|39.96|-83.00
Voronezh, Russia|51.67|39.18
Ranchi, India|23.34|85.31
Ulan Bator, Mongolia|47.91|106.88
Takeo, Cambodia|10.99|104.78
Ahvaz, Iran|31.32|48.68
Arequipa, Peru|-16.40|-71.53
Padang, Indonesia|-0.95|100.35
Hubli, India|15.35|75.13
Marrakesh, Morocco|31.63|-8.00
Denpasar, Indonesia|-8.65|115.22
Kampung Baru Subang, Malaysia|3.15|101.53
Fort Worth, TX, USA|32.73|-97.32
Indianapolis, IN, USA|39.77|-86.16
Charlotte, NC, USA|35.23|-80.84
Duque de Caxias, RJ, Brazil|-22.79|-43.31
Jos, Nigeria|9.93|8.89
Valencia, Spain|39.47|-0.38
Ilorin, Nigeria|8.50|4.54
Callao, Peru|-12.06|-77.12
La Paz, Bolivia|-16.50|-68.15
Ottawa, Canada|45.41|-75.70
Barquisimeto, Venezuela|10.06|-69.36
Chihuahua, Mexico|28.64|-106.09
Nanning, China|22.82|108.32
Freetown, Sierra Leone|8.49|-13.24
Johor Bahru, Malaysia|1.47|103.76
Jerusalem, Israel|31.77|35.22
Bandar Lampung, Indonesia|-5.43|105.26
Bogor, Indonesia|-6.59|106.79
Narela, India|28.85|77.09
Mombasa, Kenya|-4.05|39.66
Cebu City, Philippines|10.32|123.89
Muscat, Oman|23.58|58.41
Zaporizhia, Ukraine|47.82|35.19
Marseille, France|43.30|5.38
Zarqa, Jordan|32.07|36.09
Naucalpan de Juárez, Mexico|19.48|-99.24
Çankaya, Türkiye|39.92|32.86
Rahim Yar Khan, Pakistan|28.42|70.30
Pasragad Branch, Iran|34.78|48.47
Boumerdas, Algeria|36.77|3.48
Jalandhar, India|31.33|75.58
Thiruvananthapuram, India|8.49|76.95
Sakai, Japan|34.58|135.47
Anyang, China|36.10|114.38
San Miguel de Tucumán, Argentina|-26.82|-65.22
Cotonou, Benin|6.37|2.42
Salem, India|11.65|78.16
Mérida, Mexico|20.98|-89.62
Tiruchirappalli, India|10.82|78.70
Homs, Syria|34.73|36.72
Hohhot, China|40.81|111.65
Niamey, Niger|13.51|2.11
Tainan, Taiwan|22.99|120.21
Shangyu, China|30.02|120.87
Łódź, Poland|51.77|19.47
Dammam, Saudi Arabia|26.43|50.10
Xining, China|36.63|101.76
Kahrīz, Iran|34.38|47.06
Kota, India|25.18|75.84
Natal, RN, Brazil|-5.79|-35.21
Bhubaneshwar, India|20.27|85.83
Qinhuangdao, China|39.93|119.59
Hengyang, China|26.89|112.62
Antalya, Türkiye|36.91|30.70
Kraków, Poland|50.06|19.94
Alīgarh, India|27.88|78.07
Da Nang, Vietnam|16.07|108.22
Pietermaritzburg, South Africa|-29.62|30.39
Lomé, Togo|6.13|1.22
Trujillo, Peru|-8.12|-79.03
Malang, Indonesia|-7.98|112.63
Ciudad Guayana, Venezuela|8.35|-62.64
Bareilly, India|28.37|79.43
Kigali, Rwanda|-1.95|30.06
Teresina, PI, Brazil|-5.09|-42.80
Xinxiang, China|35.19|113.80
São Bernardo do Campo, SP, Brazil|-23.69|-46.56
Hegang, China|47.35|130.30
Riga, Latvia|56.95|24.11
Amsterdam, Netherlands|52.37|4.89
Oyo, Nigeria|7.85|3.93
Quetta, Pakistan|30.18|67.00
Nottingham, United Kingdom|52.95|-1.15
Campo Grande, MS, Brazil|-20.44|-54.65
Ashgabat, Turkmenistan|37.95|58.38
Muzaffarābād, Pakistan|34.37|73.47
Bağcılar, Türkiye|41.04|28.86
As Sulaymānīyah, Iraq|35.56|45.43
San Luis Potosí, Mexico|22.15|-100.98
Aguascalientes, Mexico|21.88|-102.28
Cúcuta, Colombia|7.89|-72.51
Morādābād, India|28.84|78.78
N'Djamena, Chad|12.11|15.04
Langfang, China|39.51|116.69
Zhumadian, China|32.98|114.03
Yantai, China|37.48|121.44
Lviv, Ukraine|49.84|24.02
Hermosillo, Mexico|29.10|-110.98
Edmonton, Canada|53.55|-113.47
Jeonju, South Korea|35.82|127.15
Saltillo, Mexico|25.42|-101.01
Zhuzhou, China|27.83|113.15
Bhiwandi, India|19.30|73.06
Pekanbaru, Indonesia|0.52|101.44
Sevilla, Spain|37.38|-5.97
Tol’yatti, Russia|53.53|49.35
Jaboatão, PE, Brazil|-8.18|-35.00
Shizuoka, Japan|34.98|138.38
Santo Domingo Oeste, Dominican Republic|18.50|-70.00
Rājshāhi, Bangladesh|24.37|88.60
Santo Domingo Este, Dominican Republic|18.49|-69.86
City of Balikpapan, Indonesia|-1.24|116.89
Battagram, Pakistan|34.68|73.02
Changzhi, China|35.21|111.74
Bulawayo, Zimbabwe|-20.15|28.58
Zagreb, Croatia|45.81|15.98
Agadir, Morocco|30.42|-9.60
Sarajevo, Bosnia & Herzegovina|43.85|18.36
La Plata, Argentina|-34.92|-57.95
Tunis, Tunisia|36.82|10.17
Zhangjiakou, China|40.81|114.88
Zigong, China|29.34|104.78
Mexicali, Mexico|32.63|-115.45
Fuxin, China|42.02|121.66
Enugu, Nigeria|6.44|7.50
Tangier, Morocco|35.77|-5.80
Huangshi, China|30.25|115.05
Liaoyang, China|41.27|123.17
Sheffield, United Kingdom|53.38|-1.47
Seattle, WA, USA|47.61|-122.33
Denver, CO, USA|39.74|-104.98
El Paso, TX, USA|31.76|-106.49
Kumamoto, Japan|32.81|130.69
Raipur, India|21.23|81.63
General Santos, Philippines|6.11|125.17
Dushanbe, Tajikistan|38.54|68.78
Osasco, SP, Brazil|-23.53|-46.79
Detroit, MI, USA|42.33|-83.05
Culiacán, Mexico|24.79|-107.39
Matola, Mozambique|-25.96|32.46
Zaragoza, Spain|41.66|-0.88
Xiangtan, China|27.85|112.90
Guadalupe, Mexico|25.68|-100.26
Acapulco de Juárez, Mexico|16.85|-99.91
Ipoh, Malaysia|4.58|101.08
Mississauga, Canada|43.58|-79.66
Boston, MA, USA|42.36|-71.06
Puyang Chengguanzhen, China|35.71|115.01
Nantong, China|32.03|120.87
Mudanjiang, China|44.58|129.60
Athens, Greece|37.98|23.73
Santo André, SP, Brazil|-23.66|-46.54
Nouakchott, Mauritania|18.09|-15.98
Pointe-Noire, Congo - Brazzaville|-4.78|11.86
Memphis, TN, USA|35.15|-90.05
Tlalnepantla, Mexico|19.54|-99.20
Kryvyi Rih, Ukraine|47.91|33.38
João Pessoa, PB, Brazil|-7.12|-34.86
Ansan-si, South Korea|37.32|126.82
Benghazi, Libya|32.11|20.07
Frankfurt am Main, Germany|50.12|8.68
Krasnodar, Russia|45.04|38.98
Guilin, China|25.28|110.29
Palermo, Italy|38.13|13.34
Colombo, Sri Lanka|6.94|79.85
Lilongwe, Malawi|-13.97|33.79
Oran, Algeria|35.70|-0.64
Diyarbakır, Türkiye|37.91|40.22
Taguig, Philippines|14.52|121.08
Ulyanovsk, Russia|54.33|48.39
Kotli, Pakistan|33.52|73.90
Okayama, Japan|34.65|133.93
Zhanjiang, China|21.28|110.34
Al Aḩmadī, Kuwait|29.08|48.08
Yogyakarta, Indonesia|-7.80|110.36
North York, Canada|43.77|-79.42
Chisinau, Moldova|47.01|28.86
Wrocław, Poland|51.10|17.03
Cheongju-si, South Korea|36.64|127.49
Anyang-si, South Korea|37.39|126.93
Tébessa, Algeria|35.40|8.12
Zhenjiang, China|32.21|119.46
Portland, OR, USA|45.52|-122.68
Winnipeg, Canada|49.88|-97.15
Dandong, China|40.13|124.39
Oklahoma City, OK, USA|35.47|-97.52
Izhevsk, Russia|56.85|53.20
Jaboatão dos Guararapes, PE, Brazil|-8.11|-35.01
Shaoguan, China|24.80|113.58
Yancheng, China|33.36|120.16
Cancún, Mexico|21.17|-86.85
Contagem, MG, Brazil|-19.93|-44.05
Santiago de Querétaro, Mexico|20.59|-100.39
Bhilai, India|21.21|81.43
Panshan, China|41.19|122.05
Djibouti, Djibouti|11.59|43.15
Las Vegas, NV, USA|36.17|-115.14
Baltimore, MD, USA|39.29|-76.61
Kermanshah, Iran|34.31|47.06
Coyoacán, Mexico|19.35|-99.16
Ribeirão Preto, SP, Brazil|-21.18|-47.81
Al Ḩudaydah, Yemen|14.80|42.95
Pasig City, Philippines|14.59|121.06
Bristol, United Kingdom|51.46|-2.60
Jamshedpur, India|22.80|86.19
Haikou, China|20.05|110.34
Ta‘izz, Yemen|13.58|44.02
São José dos Campos, SP, Brazil|-23.18|-45.89
Santa María Chimalhuacán, Mexico|19.42|-98.95
Taizhou, China|32.49|119.91
Xingtai, China|37.06|114.49
Borivli, India|19.23|72.86
Torreón, Mexico|25.54|-103.42
Yaroslavl, Russia|57.63|39.87
Benoni, South Africa|-26.19|28.32
Hamamatsu, Japan|34.70|137.73
Cochin, India|9.94|76.26
Jinzhou, China|41.11|121.14
Amrāvati, India|20.93|77.75
Abu Dhabi, United Arab Emirates|24.45|54.40
Haiphong, Vietnam|20.86|106.68
Washington, D.C., DC, USA|38.90|-77.04
Islamabad, Pakistan|33.72|73.04
Kirkuk, Iraq|35.47|44.39
Sāngli, India|16.85|74.56
Milwaukee, WI, USA|43.04|-87.91
Vancouver, Canada|49.25|-123.12
Scarborough, Canada|43.77|-79.26
Shuangyashan, China|46.64|131.15
Situbondo, Indonesia|-7.71|114.01
Barnaul, Russia|53.36|83.76
Rotterdam, Netherlands|51.92|4.48
Morelia, Mexico|19.70|-101.18
Luancheng, China|37.88|114.65
Rasht, Iran|37.28|49.59
Abeokuta, Nigeria|7.16|3.35
Essen, Germany|51.46|7.01
Kayseri, Türkiye|38.73|35.49
Glasgow, United Kingdom|55.87|-4.26
Gold Coast, Australia|-28.00|153.43
Yingkou, China|40.66|122.23
Abuja, Nigeria|9.06|7.50
Las Piñas, Philippines|14.45|120.98
Zhangzhou, China|24.51|117.66
Stuttgart, Germany|48.78|9.18
Reynosa, Mexico|26.08|-98.29
Dortmund, Germany|51.51|7.47
Vladivostok, Russia|43.11|131.87
Irkutsk, Russia|52.30|104.30
Blantyre, Malawi|-15.78|35.01
Üsküdar, Türkiye|41.02|29.01
Genoa, Italy|44.40|8.94
Cuttack, India|20.46|85.88
Oslo, Norway|59.91|10.75
Hachiōji, Japan|35.66|139.32
Khabarovsk, Russia|48.48|135.08
Libreville, Gabon|0.39|9.45
Kerman, Iran|30.28|57.08
Chiclayo, Peru|-6.77|-79.84
Orūmīyeh, Iran|37.55|45.08
Bahçelievler, Türkiye|41.00|28.86
Bengbu, China|32.94|117.36
Bīkaner, India|28.02|73.31
Tlaquepaque, Mexico|20.64|-103.29
Tlalpan, Mexico|19.30|-99.16
Umraniye, Türkiye|41.02|29.12
Düsseldorf, Germany|51.22|6.78
Banjarmasin, Indonesia|-3.32|114.59
Göteborg, Sweden|57.71|11.97
Shihezi, China|44.30|86.04
Bucaramanga, Colombia|7.13|-73.12
Kuching, Malaysia|1.55|110.33
Poznań, Poland|52.41|16.93
Málaga, Spain|36.72|-4.42
Bouaké, Côte d’Ivoire|7.69|-5.03
Nyala, Sudan|12.05|24.88
Asmara, Eritrea|15.34|38.93
Sokoto, Nigeria|13.06|5.24
Uberlândia, MG, Brazil|-18.92|-48.28
Onitsha, Nigeria|6.15|6.79
Albuquerque, NM, USA|35.08|-106.65
Hamhŭng, North Korea|39.92|127.54
Sorocaba, SP, Brazil|-23.50|-47.46
Helsinki, Finland|60.17|24.94
Warangal, India|18.00|79.58
Santiago de Cuba, Cuba|20.02|-75.83
Siping, China|43.16|124.38
Kagoshima, Japan|31.57|130.55
Surakarta, Indonesia|-7.56|110.83
Huai'an, China|33.59|119.02
Bhavnagar, India|21.76|72.15
Mar del Plata, Argentina|-38.00|-57.56
Bahawalpur, Pakistan|29.40|71.68
Zahedan, Iran|29.50|60.86
Aden, Yemen|12.78|45.04
Nanded, India|19.16|77.31
Orenburg, Russia|51.77|55.10
Changwon, South Korea|35.23|128.68
Pristina, Kosovo|42.67|21.17
Jiamusi, China|46.80|130.32
Antipolo, Philippines|14.63|121.12
Neijiang, China|29.58|105.06
Bremen, Germany|53.08|8.81
Meknès, Morocco|33.89|-5.55
Banqiao, Taiwan|25.01|121.47
Sargodha, Pakistan|32.09|72.67
Bangui, Central African Republic|4.36|18.55
Vilnius, Lithuania|54.69|25.28
Yangzhou, China|32.40|119.44
Novokuznetsk, Russia|53.76|87.11
Kisangani, Congo - Kinshasa|0.52|25.19
Port Said, Egypt|31.27|32.30
Mersin, Türkiye|36.81|34.64
Tuxtla, Mexico|16.76|-93.11
Raurkela, India|22.22|84.86
Warri, Nigeria|5.52|5.75
Guli, China|28.88|120.03
Ebute Ikorodu, Nigeria|6.60|3.49
Tanggu, China|39.02|117.65
Jiangmen, China|22.58|113.08
Cuauhtémoc, Mexico|19.45|-99.15
Tucson, AZ, USA|32.22|-110.93
Nashville, TN, USA|36.17|-86.78
Ta’if, Saudi Arabia|21.27|40.42
Beira, Mozambique|-19.84|34.84
Guntur, India|16.30|80.46
Touba, Senegal|14.85|-15.88
Québec, Canada|46.81|-71.21
Hamadān, Iran|34.80|48.51
Cangzhou, China|38.32|116.87
San Salvador, El Salvador|13.69|-89.19
Dehra Dūn, India|30.32|78.03
Cuiabá, MT, Brazil|-15.60|-56.10
Petaling Jaya, Malaysia|3.11|101.61
Macau, Macao SAR China|22.20|113.55
Bhayandar, India|19.30|72.85
Esenler, Türkiye|41.04|28.88
Ryazan’, Russia|54.63|39.69
Fresno, CA, USA|36.75|-119.77
Hamilton, Canada|43.25|-79.85
Tyumen, Russia|57.15|65.53
Durgapur, India|23.52|87.31
Victoria de Durango, Mexico|24.02|-104.66
Ajmer, India|26.45|74.64
Lisbon, Portugal|38.72|-9.13
Changde, China|29.03|111.70
Jiaozuo, China|35.24|113.23
Ulhasnagar, India|19.22|73.15
Kolhāpur, India|16.70|74.23
Lipetsk, Russia|52.60|39.57
Siliguri, India|26.71|88.43
Hannover, Germany|52.37|9.73
Eskişehir, Türkiye|39.78|30.52
Āzādshahr, Iran|34.79|48.57
Salta, Argentina|-24.79|-65.41
Penza, Russia|53.20|45.00
Tembisa, South Africa|-26.00|28.23
Bilimora, India|20.77|72.96
Mykolayiv, Ukraine|46.97|32.00
Aparecida de Goiânia, GO, Brazil|-16.82|-49.24
Puente Alto, Chile|-33.61|-70.58
Makati City, Philippines|14.55|121.03
Tonghua, China|41.72|125.93
Naberezhnyye Chelny, Russia|55.73|52.41
Leicester, United Kingdom|52.64|-1.13
Wuhu, China|31.34|118.37
Niigata, Japan|37.89|139.01
Leipzig, Germany|51.34|12.37
Duisburg, Germany|51.43|6.77
Āsansol, India|23.68|86.98
Arāk, Iran|34.09|49.70
Astrakhan, Russia|46.35|48.04
Zhuhai, China|22.28|113.57
Pohang, South Korea|36.03|129.36
Nürnberg, Germany|49.45|11.08
Shashi, China|30.31|112.24
Makhachkala, Russia|42.98|47.50
Cimahi, Indonesia|-6.87|107.54
Wuwei, China|37.93|102.63
Jamnagar, India|22.47|70.07
Sacramento, CA, USA|38.58|-121.49
Aracaju, SE, Brazil|-10.91|-37.07
Ajman City, United Arab Emirates|25.40|55.48
Jianshui, China|24.28|101.22
Port Sudan, Sudan|19.62|37.22
Santa Fe, Argentina|-31.65|-60.71
San Pedro Sula, Honduras|15.50|-88.03
Toluca, Mexico|19.29|-99.65
Ciudad López Mateos, Mexico|19.56|-99.26
Suez, Egypt|29.97|32.53
Dresden, Germany|51.05|13.74
Tomsk, Russia|56.50|84.97
Masina, Congo - Kinshasa|-4.38|15.39
Sahāranpur, India|29.97|77.55
Cuautitlán Izcalli, Mexico|19.64|-99.22
Gulbarga, India|17.34|76.84
Bhātpāra, India|22.87|88.40
Najaf, Iraq|32.03|44.35
Feira de Santana, BA, Brazil|-12.27|-38.97
Shah Alam, Malaysia|3.09|101.53
Mariupol, Ukraine|47.10|37.54
Himeji, Japan|34.82|134.70
Homyel', Belarus|52.43|30.98
Qionghai, China|19.24|110.46
Okene, Nigeria|7.55|6.24
Uijeongbu-si, South Korea|37.74|127.05
East London, South Africa|-33.02|27.91
Yazd, Iran|31.90|54.37
Hargeysa, Somalia|9.56|44.06
Sialkot, Pakistan|32.49|74.53
Kemerovo, Russia|55.33|86.08
Yichang, China|30.71|111.28
Hwaseong-si, South Korea|37.21|126.82
Kansas City, MO, USA|39.10|-94.58
Yinchuan, China|38.47|106.27
Skopje, North Macedonia|42.00|21.43
Vereeniging, South Africa|-26.67|27.93
The Hague, Netherlands|52.08|4.30
Long Beach, CA, USA|33.77|-118.19
Mixco, Guatemala|14.63|-90.61
Lyon, France|45.75|4.85
Londrina, PR, Brazil|-23.31|-51.16
Mesa, AZ, USA|33.42|-111.82
Matsudo, Japan|35.78|139.90
Juiz de Fora, MG, Brazil|-21.76|-43.35
Nishinomiya-hama, Japan|34.72|135.33
Tula, Russia|54.20|37.62
Staten Island, NY, USA|40.56|-74.14
Kawaguchi, Japan|35.81|139.71
Ciudad Apodaca, Mexico|25.78|-100.19
Zunyi, China|27.69|106.91
Jiaxing, China|30.75|120.75
Belford Roxo, RJ, Brazil|-22.76|-43.40
Jammu, India|32.74|74.87
Liaoyuan, China|42.90|125.14
Edinburgh, United Kingdom|55.95|-3.20
Atlanta, GA, USA|33.75|-84.39
Kananga, Congo - Kinshasa|-5.90|22.42
Bloemfontein, South Africa|-29.12|26.21
Xiangyang, China|32.04|112.14
Gdańsk, Poland|54.35|18.65
Calabar, Nigeria|4.96|8.33
Dadukou, China|26.55|101.71
Joinville, SC, Brazil|-26.30|-48.85
Ḩamāh, Syria|35.13|36.76
Kurnool, India|15.83|78.04
Antwerpen, Belgium|51.22|4.40
Kanazawa, Japan|36.60|136.62
Karabağlar, Türkiye|38.37|27.14
Zamboanga, Philippines|6.91|122.07
Kirov, Russia|58.60|49.66
Ujjain, India|23.18|75.78
Kota Kinabalu, Malaysia|5.97|116.07
Colorado Springs, CO, USA|38.83|-104.82
Niterói, RJ, Brazil|-22.88|-43.10
Hengshui, China|37.73|115.70
Tabuk, Saudi Arabia|28.40|36.57
Pontianak, Indonesia|-0.03|109.33
Leeds, United Kingdom|53.80|-1.55
Namp’o, North Korea|38.74|125.41
Bacolod City, Philippines|10.67|122.95
São João de Meriti, RJ, Brazil|-22.80|-43.37
Mansilingan, Philippines|10.63|122.98
Virginia Beach, VA, USA|36.85|-75.98
Rāmgundam, India|18.80|79.45
Luhansk, Ukraine|48.57|39.32
Manado, Indonesia|1.48|124.85
Karagandy, Kazakhstan|49.80|73.10
Raleigh, NC, USA|35.77|-78.64
Jining, China|35.41|116.58
Constantine, Algeria|36.37|6.61
Wenshan City, China|23.36|104.25
Juba, South Sudan|4.85|31.58
Muratpaşa, Türkiye|36.89|30.76
Utsunomiya, Japan|36.57|139.88
Heroica Matamoros, Mexico|25.88|-97.50
Şanlıurfa, Türkiye|37.17|38.79
Chengde, China|40.95|117.96
Ōita, Japan|33.23|131.60
Cardiff, United Kingdom|51.48|-3.18
San Juan, Argentina|-31.54|-68.54
Cheboksary, Russia|56.13|47.25
Boksburg, South Africa|-26.21|28.26
Cagayan de Oro, Philippines|8.48|124.65
Omaha, NE, USA|41.26|-95.94
Matsuyama, Japan|33.84|132.77
San Nicolás de los Garza, Mexico|25.74|-100.30
Amagasaki, Japan|34.72|135.42
Shyamnagar, India|22.83|88.37
Dasmariñas, Philippines|14.33|120.94
Malatya, Türkiye|38.35|38.32
Miami, FL, USA|25.77|-80.19
Nangi, India|22.51|88.22
Pereira, Colombia|4.81|-75.70
Kozhikode, India|11.25|75.78
Mawlamyine, Myanmar (Burma)|16.49|97.63
Iquitos, Peru|-3.75|-73.25
Kurashiki, Japan|34.58|133.77
Sunch’ŏn, North Korea|39.43|125.93
Sultangazi, Türkiye|41.11|28.87
Garoua, Cameroon|9.30|13.40
Murcia, Spain|37.99|-1.13
Mwanza, Tanzania|-2.52|32.90
Uyo, Nigeria|5.05|7.93
Bei’an, China|48.27|126.60
Kousséri, Cameroon|12.08|15.03
Mālegaon, India|20.55|74.53
Davangere, India|14.47|75.93
Kaliningrad, Russia|54.71|20.51
Karbala, Iraq|32.62|44.02
Masan, South Korea|35.13|126.83
Ananindeua, PA, Brazil|-1.37|-48.37
Balikpapan, Indonesia|-1.27|116.83
Brampton, Canada|43.68|-79.77
Toulouse, France|43.60|1.44
Tel Aviv, Israel|32.08|34.78
Namangan, Uzbekistan|41.00|71.67
Katsina, Nigeria|12.99|7.60
Welkom, South Africa|-27.98|26.74
Santa Marta, Colombia|11.24|-74.20
Al Maḩallah al Kubrá, Egypt|30.97|31.17
Jalgaon, India|21.00|75.57
Yokosuka, Japan|35.28|139.67
Akola, India|20.71|77.00
Belgaum, India|15.85|74.50
Veracruz, Mexico|19.18|-96.14
Luqiao, China|28.58|121.37
Bryansk, Russia|53.25|34.37
Maltepe, Türkiye|40.94|29.16
Al Kharj, Saudi Arabia|24.16|47.33
Barcelona, Venezuela|10.14|-64.69
Chaozhou, China|23.65|116.62
Xalapa de Enríquez, Mexico|19.53|-96.92
Ado-Ekiti, Nigeria|7.62|5.22
Bratislava, Slovakia|48.15|17.11
Gaya, India|24.80|85.00
Udaipur, India|24.59|73.71
Likasi, Congo - Kinshasa|-10.98|26.74
Luxor, Egypt|25.70|32.64
Ibagué, Colombia|4.44|-75.23
Shaoxing, China|30.00|120.58
Ivanovo, Russia|57.00|40.97
Erzurum, Türkiye|39.91|41.28
Akure, Nigeria|7.25|5.19
Asyūţ, Egypt|27.18|31.18
Jambi City, Indonesia|-1.60|103.62
Al Manşūrah, Egypt|31.04|31.38
Oakland, CA, USA|37.80|-122.27
Korba, India|22.35|82.70
Bokāro, India|23.79|85.96
San Juan, Puerto Rico|18.47|-66.11
Kolwezi, Congo - Kinshasa|-10.71|25.47
Auckland, New Zealand|-36.85|174.76
Sukkur, Pakistan|27.70|68.86
Mangalore, India|12.92|74.86
Luohe, China|33.56|114.04
Pasay, Philippines|14.54|121.00
Sevastopol, Ukraine|44.61|33.52
Azcapotzalco, Mexico|19.49|-99.19
Shymkent, Kazakhstan|42.30|69.60
Yangquan, China|37.86|113.56
Magnitogorsk, Russia|53.42|59.05
Jhānsi, India|25.46|78.58
Florianópolis, SC, Brazil|-27.60|-48.55
Santos, SP, Brazil|-23.96|-46.33
Maturín, Venezuela|9.75|-63.18
Minneapolis, MN, USA|44.98|-93.26
Thoothukudi, India|8.77|78.13
Ardabīl, Iran|38.25|48.29
Nagasaki, Japan|32.75|129.88
Chaoyang, China|41.57|120.46
Gaza, Palestinian Territories|31.50|34.47
Kursk, Russia|51.74|36.19
Tonalá, Mexico|20.62|-103.23
Jeju City, South Korea|33.51|126.52
Panamá, Panama|8.99|-79.52
Xochimilco, Mexico|19.25|-99.10
Szczecin, Poland|53.43|14.55
Biên Hòa, Vietnam|10.94|106.82
Villa Nueva, Guatemala|14.53|-90.59
Ribeirão das Neves, MG, Brazil|-19.77|-44.09
Hirakata, Japan|34.81|135.65
Oujda-Angad, Morocco|34.68|-1.91
Tanda, Egypt|30.79|31.00
Newcastle, South Africa|-27.76|29.93
Nellore, India|14.45|79.99
Hsinchu, Taiwan|24.80|120.97
Jixi, China|45.30|130.96
Zanzibar, Tanzania|-6.16|39.20
Tulsa, OK, USA|36.15|-95.99
Taoyuan City, Taiwan|24.99|121.30
Kassala, Sudan|15.45|36.40
Lekki, Nigeria|6.41|4.09
Palma, Spain|39.57|2.65
Kitwe, Zambia|-12.80|28.21
Nasiriyah, Iraq|31.06|46.26
Tver, Russia|56.86|35.90
Machida, Japan|35.54|139.45
Yangjiang, China|21.86|111.96
Khmelnytskyi, Ukraine|49.42|27.00
Gifu-shi, Japan|35.42|136.76
Tiruppur, India|11.12|77.35
Keelung, Taiwan|25.13|121.74
Al Hoceïma, Morocco|35.25|-3.94
Manchester, United Kingdom|53.48|-2.24
Surrey, Canada|49.11|-122.83
Vila Velha, ES, Brazil|-20.33|-40.29
Weifang, China|36.71|119.10
Fujisawa, Japan|35.35|139.48
Ndola, Zambia|-12.96|28.64
Kollam, India|8.88|76.58
Serra, ES, Brazil|-20.13|-40.31
Samsun, Türkiye|41.28|36.34
Tallinn, Estonia|59.44|24.75
Bamenda, Cameroon|5.96|10.15
El Obeid, Sudan|13.18|30.22
Bello, Colombia|6.34|-75.56
Xinpu, China|34.60|119.16
Sandakan, Malaysia|5.84|118.12
Buraydah, Saudi Arabia|26.33|43.97
Kandahār, Afghanistan|31.61|65.71
Diadema, SP, Brazil|-23.69|-46.62
Wichita, KS, USA|37.69|-97.34
New Orleans, LA, USA|29.95|-90.08
Comilla, Bangladesh|23.46|91.19
Samut Prakan, Thailand|13.60|100.60
Nampula, Mozambique|-15.12|39.27
Arlington, TX, USA|32.74|-97.11
Cleveland, OH, USA|41.50|-81.70
Bissau, Guinea-Bissau|11.86|-15.60
Iloilo, Philippines|10.70|122.56
Khamis Mushait, Saudi Arabia|18.30|42.73
Campos dos Goytacazes, RJ, Brazil|-21.75|-41.33
Resistencia, Argentina|-27.46|-58.98
Mişrātah, Libya|32.38|15.09
Mauá, SP, Brazil|-23.67|-46.46
Abomey-Calavi, Benin|6.45|2.36
Bochum, Germany|51.48|7.22
Toyonaka, Japan|34.78|135.47
Iztacalco, Mexico|19.40|-99.10
Betim, MG, Brazil|-19.97|-44.20
Fukuyama, Japan|34.48|133.37
N’dalatando, Angola|-9.30|14.91
Delmas 73, Haiti|18.54|-72.30
Pasto, Colombia|1.21|-77.28
Batman, Türkiye|37.89|41.13
Wellington, New Zealand|-41.29|174.78
Las Palmas de Gran Canaria, Spain|28.10|-15.41
Mazatlán, Mexico|23.23|-106.41
Caxias do Sul, RS, Brazil|-29.17|-51.18
Nizhny Tagil, Russia|57.92|59.97
Irapuato, Mexico|20.68|-101.36
Dezhou, China|37.45|116.31
Krugersdorp, South Africa|-26.09|27.78
Pānihāti, India|22.69|88.37
Shibganj, Bangladesh|25.00|89.32
Toyohashi, Japan|34.77|137.38
Zhoukou, China|33.63|114.63
Laval, Canada|45.57|-73.69
Huancayo, Peru|-12.07|-75.20
Makiyivka, Ukraine|48.05|37.93
Putian, China|25.44|119.01
Kahramanmaraş, Türkiye|37.58|36.93
Minato, Japan|34.22|135.15
Tirana, Albania|41.33|19.82
São José do Rio Preto, SP, Brazil|-20.82|-49.38
Kaunas, Lithuania|54.90|23.91
Nuevo Laredo, Mexico|27.48|-99.52
Bakersfield, CA, USA|35.37|-119.02
Zhangjiakou Shi Xuanhua Qu, China|40.61|115.04
Seremban, Malaysia|2.73|101.94
Miguel Hidalgo, Mexico|19.43|-99.20
Stoke-on-Trent, United Kingdom|53.00|-2.19
Pingxiang, China|27.62|113.85
Van, Türkiye|38.49|43.38
Honolulu, HI, USA|21.31|-157.86
Abadan, Iran|30.34|48.30
Fenghuang, China|27.94|109.60
Puerto La Cruz, Venezuela|10.21|-64.63
Brno, Czechia|49.20|16.61
Mahilyow, Belarus|53.92|30.34
Natore, Bangladesh|24.41|88.99
Tampa, FL, USA|27.95|-82.46
Canberra, Australia|-35.28|149.13
Nara-shi, Japan|34.69|135.80
Ahmadnagar, India|19.09|74.74
Dhūlia, India|20.90|74.78
Olinda, PE, Brazil|-8.01|-34.86
Kenitra, Morocco|34.26|-6.58
Bydgoszcz, Poland|53.12|18.01
Kuantan, Malaysia|3.81|103.33
Bologna, Italy|44.49|11.34
Cheonan, South Korea|36.81|127.15
Petare, Venezuela|10.48|-66.81
Larkana, Pakistan|27.56|68.21
Al Qadarif, Sudan|14.03|35.38
Christchurch, New Zealand|-43.53|172.63
Stavropol’, Russia|45.04|41.97
Toyota, Japan|35.08|137.15
Manukau City, New Zealand|-36.99|174.88
Zhaoqing, China|23.05|112.46
Ataşehir, Türkiye|40.98|29.12
Bhāgalpur, India|25.24|86.97
Shekhupura, Pakistan|31.71|73.99
Carapicuíba, SP, Brazil|-23.52|-46.84
Wuppertal, Germany|51.26|7.15
Tamale, Ghana|9.40|-0.84
Ulan-Ude, Russia|51.83|107.61
Nagano, Japan|36.65|138.18
Bobo-Dioulasso, Burkina Faso|11.18|-4.30
Lublin, Poland|51.25|22.57
Huocheng, China|44.05|80.87
Aurora, CO, USA|39.73|-104.83
Coventry, United Kingdom|52.41|-1.51
Halifax, Canada|44.65|-63.57
Anqing, China|30.51|117.05
Taraz, Kazakhstan|42.90|71.37
San Jose del Monte, Philippines|14.81|121.05
Manizales, Colombia|5.07|-75.52
Kwangmyŏng, South Korea|37.48|126.87
Zanjān, Iran|36.68|48.50
Iwaki, Japan|37.05|140.88
Bacoor, Philippines|14.46|120.94
Asahikawa, Japan|43.77|142.36
Xico, Mexico|19.27|-98.95
Kimhae, South Korea|35.23|128.88
Arkhangel’sk, Russia|64.54|40.54
Ambon, Indonesia|-3.70|128.18
Samarinda, Indonesia|-0.49|117.15
Benito Juarez, Mexico|19.40|-99.16
Bilbao, Spain|43.26|-2.93
Santiago del Estero, Argentina|-27.80|-64.26
Takatsuki, Japan|34.85|135.62
Thessaloníki, Greece|40.64|22.93
Villahermosa, Mexico|17.99|-92.93
Barinas, Venezuela|8.62|-70.21
Neiva, Colombia|2.93|-75.28
Ciudad General Escobedo, Mexico|25.80|-100.32
Okazaki, Japan|34.95|137.17
Bandar Abbas, Iran|27.19|56.28
Vinnytsia, Ukraine|49.23|28.48
Ras Al Khaimah City, United Arab Emirates|25.79|55.94
Anshun, China|26.25|105.93
Suita, Japan|34.76|135.52
Wakayama, Japan|34.23|135.17
Anaheim, CA, USA|33.84|-117.91
Hualien City, Taiwan|23.98|121.60
Lapu-Lapu City, Philippines|10.31|123.95
Punāsa, India|22.24|76.39
Muzaffarnagar, India|29.47|77.70
Florence, Italy|43.78|11.25
Sanandaj, Iran|35.31|47.00
Latur, India|18.40|76.57
Campina Grande, PB, Brazil|-7.23|-35.88
Etobicoke, Canada|43.65|-79.57
Camagüey, Cuba|21.38|-77.92
London, Canada|42.98|-81.23
Chifeng, China|42.27|118.96
Hŭngnam, North Korea|39.83|127.62
Nur-Sultan, Kazakhstan|51.18|71.45
Belgorod, Russia|50.61|36.58
Kosti, Sudan|13.16|32.66
Taihecun, China|45.76|130.85
Doha, Qatar|25.29|51.53
Turmero, Venezuela|10.23|-67.47
Kurgan, Russia|55.45|65.33
Rangpur, Bangladesh|25.75|89.25
Bhimbar, Pakistan|32.97|74.08
Vitebsk, Belarus|55.19|30.20
Iligan, Philippines|8.23|124.24
Soledad, Colombia|10.92|-74.76
Shiqi, China|22.52|113.39
Piracicaba, SP, Brazil|-22.73|-47.65
Zürich, Switzerland|47.37|8.55
Kūkatpalli, India|17.48|78.41
Jhang Sadr, Pakistan|31.27|72.32
Arusha, Tanzania|-3.37|36.68
Ambattūr, India|13.10|80.16
Kōriyama, Japan|37.40|140.38
Plovdiv, Bulgaria|42.15|24.75
Celaya, Mexico|20.52|-100.82
Chitungwiza, Zimbabwe|-18.01|31.08
Kashiwa, Japan|35.86|139.98
Latakia, Syria|35.53|35.79
Aksu, China|41.18|80.28
Serekunda, Gambia|13.44|-16.68
Tokorozawa, Japan|35.80|139.47
Corrientes, Argentina|-27.47|-58.83
Kaluga, Russia|54.53|36.28
Macapá, AP, Brazil|0.04|-51.07
Cuernavaca, Mexico|18.93|-99.23
Nice, France|43.70|7.27
Kaesŏng, North Korea|37.97|126.55
Ciudad Bolívar, Venezuela|8.13|-63.54
Kawagoe, Japan|35.91|139.49
Tungi, Bangladesh|23.89|90.40
Randburg, South Africa|-26.09|28.00
Bellary, India|15.14|76.92
Itaquaquecetuba, SP, Brazil|-23.49|-46.35
Simferopol, Ukraine|44.96|34.11
Kochi, Japan|33.55|133.53
Sunderland, United Kingdom|54.90|-1.38
Santa Ana, CA, USA|33.75|-117.87
Bauru, SP, Brazil|-22.31|-49.06
San José, Costa Rica|9.93|-84.08
Alicante, Spain|38.35|-0.48
Takamatsu, Japan|34.33|134.05
Tieling, China|42.29|123.84
Qazvin, Iran|36.27|50.00
Muzaffarpur, India|26.12|85.39
Kāmārhāti, India|22.67|88.37
Tepic, Mexico|21.51|-104.90
Wad Medani, Sudan|14.40|33.52
Jincheng, China|35.50|112.83
Montes Claros, MG, Brazil|-16.73|-43.86
Bielefeld, Germany|52.03|8.53
Bujumbura, Burundi|-3.38|29.36
Mandaue City, Philippines|10.32|123.92
Khorramshahr, Iran|30.44|48.18
Mathura, India|27.50|77.67
Khorramabad, Iran|33.49|48.36
Soyapango, El Salvador|13.71|-89.14
Patiāla, India|30.34|76.39
Wŏnsan, North Korea|39.15|127.44
Pavlodar, Kazakhstan|52.28|76.97
Córdoba, Spain|37.89|-4.77
Chānda, India|19.95|79.30
Canoas, RS, Brazil|-29.92|-51.18
Sochi, Russia|43.60|39.73
Chongjin, North Korea|41.80|129.78
Yanji, China|42.91|129.51
Bhīlwāra, India|25.35|74.64
Tétouan, Morocco|35.58|-5.37
Mogi das Cruzes, SP, Brazil|-23.52|-46.19
Toyama, Japan|36.70|137.22
Piura, Peru|-5.19|-80.63
Birkenhead, United Kingdom|53.39|-3.01
Thrissur, India|10.52|76.22
Brahmapur, India|19.31|84.79
São Vicente, SP, Brazil|-23.96|-46.39
Orël, Russia|52.97|36.08
Corpus Christi, TX, USA|27.80|-97.40
Suizhou, China|31.71|113.36
Posadas, Argentina|-27.37|-55.90
Al ‘Amārah, Iraq|31.84|47.14
Volzhskiy, Russia|48.79|44.78
Riverside, CA, USA|33.95|-117.40
Ixtapaluca, Mexico|19.32|-98.88
Villavicencio, Colombia|4.14|-73.63
Jundiaí, SP, Brazil|-23.19|-46.88
San Miguelito, Panama|9.05|-79.47
Smolensk, Russia|54.78|32.04
Ciudad del Este, Paraguay|-25.51|-54.61
Pelotas, RS, Brazil|-31.77|-52.34
Kherson, Ukraine|46.66|32.62
Shāhjānpur, India|27.88|79.91
Akita, Japan|39.72|140.12
Thiès, Senegal|14.79|-16.93
Maroua, Cameroon|10.59|14.32
Morón, Argentina|-34.65|-58.62
Anápolis, GO, Brazil|-16.33|-48.95
Shimoga, India|13.93|75.57
Samarkand, Uzbekistan|39.65|66.96
Murmansk, Russia|68.98|33.09
Islington, United Kingdom|51.54|-0.10
Holguín, Cuba|20.89|-76.26
Ust-Kamenogorsk, Kazakhstan|49.97|82.61
Ad Dīwānīyah, Iraq|31.99|44.93
Shangrao, China|28.45|117.94
Mataram, Indonesia|-8.58|116.12
Andijon, Uzbekistan|40.78|72.34
Reading, United Kingdom|51.46|-0.97
Iaşi, Romania|47.17|27.60
Valladolid, Spain|41.66|-4.72
Poltava, Ukraine|49.59|34.54
New Delhi, India|28.64|77.22
Koshigaya, Japan|35.89|139.79
Vladikavkaz, Russia|43.04|44.67
Hrodna, Belarus|53.69|23.83
Katowice, Poland|50.26|19.03
Rohtak, India|28.89|76.59
Baicheng, China|45.61|122.82
Chimbote, Peru|-9.09|-78.58
Cluj-Napoca, Romania|46.77|23.60
Calamba, Philippines|14.21|121.17
Bauchi, Nigeria|10.31|9.84
Cherepovets, Russia|59.13|37.90
St. Louis, MO, USA|38.63|-90.20
Armenia, Colombia|4.53|-75.68
Al Kūt, Iraq|32.51|45.82
Timişoara, Romania|45.75|21.23
Vologda, Russia|59.22|39.88
Şişli, Türkiye|41.06|28.99
Lexington-Fayette, KY, USA|38.05|-84.46
Kingston upon Hull, United Kingdom|53.74|-0.34
Soacha, Colombia|4.58|-74.22
Temara, Morocco|33.93|-6.91
Preston, United Kingdom|53.76|-2.70
Ganja, Azerbaijan|40.68|46.36
Lianshan, China|40.76|120.85
Denizli, Türkiye|37.77|29.09
Ikeja, Nigeria|6.60|3.34
Bonn, Germany|50.73|7.10
Ostrava, Czechia|49.83|18.28
Varna, Bulgaria|43.22|27.92
Vitória, ES, Brazil|-20.32|-40.34
Wusong, China|30.95|117.78
Iligan City, Philippines|8.25|124.40
Cusco, Peru|-13.52|-71.97
Maringá, PR, Brazil|-23.43|-51.94
Miyazaki, Japan|31.92|131.42
Percut, Indonesia|3.63|98.86
Pucallpa, Peru|-8.38|-74.55
Jingdezhen, China|29.29|117.21
Guarujá, SP, Brazil|-23.99|-46.26
Sariwŏn, North Korea|38.51|125.76
Vladimir, Russia|56.14|40.40
Antofagasta, Chile|-23.65|-70.40
Botshabelo, South Africa|-29.27|26.73
Bengkulu, Indonesia|-3.80|102.27
Butuan, Philippines|8.95|125.54
Tampico, Mexico|22.29|-97.88
Oshawa, Canada|43.90|-78.85
Cabuyao, Philippines|14.27|121.13
Chita, Russia|52.03|113.50
Newcastle, Australia|-32.93|151.78
Valledupar, Colombia|10.46|-73.25
Biskra, Algeria|34.85|5.73
Mannheim, Germany|49.49|8.47
Chernihiv, Ukraine|51.51|31.28
Irbid, Jordan|32.56|35.85
Tumkūr, India|13.34|77.10
Chinju, South Korea|35.19|128.08
Newport, United Kingdom|51.59|-3.00
Tawau, Malaysia|4.24|117.89
Shengli, China|37.46|118.49
Fīrozābād, India|27.15|78.40
Al Fayyūm, Egypt|29.31|30.84
Porto Velho, RO, Brazil|-8.76|-63.90
San Salvador de Jujuy, Argentina|-24.19|-65.30
Brakpan, South Africa|-26.24|28.37
Stockton, CA, USA|37.96|-121.29
Mandaluyong City, Philippines|14.58|121.04
Nizāmābād, India|18.67|78.10
Kulti, India|23.73|86.84
Ciudad Victoria, Mexico|23.74|-99.15
Tláhuac, Mexico|19.29|-99.01
Franca, SP, Brazil|-20.54|-47.40
Rājahmundry, India|17.01|81.78
Pittsburgh, PA, USA|40.44|-80.00
Craiova, Romania|44.32|23.80
Constanţa, Romania|44.18|28.63
Saransk, Russia|54.18|45.17
Mazār-e Sharīf, Afghanistan|36.71|67.11
Barddhamān, India|23.26|87.86
Malmö, Sweden|55.61|13.00
Gujrat, Pakistan|32.57|74.08
Naha, Japan|26.22|127.68
Brest, Belarus|52.10|23.69
Mardan, Pakistan|34.20|72.05
Surgut, Russia|61.25|73.42
Swansea, United Kingdom|51.62|-3.94
Xinyuan, China|43.43|83.25
Yangshuo, China|24.78|110.49
Kyzylorda, Kazakhstan|44.85|65.51
George Town, Malaysia|5.41|100.34
Biñan, Philippines|14.34|121.08
Winejok, South Sudan|9.01|27.57
Mérida, Venezuela|8.59|-71.16
Angeles City, Philippines|15.15|120.58
Bradford, United Kingdom|53.79|-1.75
Santol, Philippines|15.16|120.57
Anchorage, AK, USA|61.22|-149.90
Ciudad Obregón, Mexico|27.49|-109.94
Kasugai, Japan|35.25|136.97
Jember, Indonesia|-8.17|113.70
Aomori, Japan|40.82|140.73
Ōtsu, Japan|35.00|135.87
Bārāsat, India|22.72|88.48
Elazığ, Türkiye|38.67|39.22
Okanagan, Canada|50.36|-119.35
Cherkasy, Ukraine|49.43|32.06
Vigo, Spain|42.23|-8.72
Akashi, Japan|34.66|135.01
Bāli, India|22.65|88.34
Cincinnati, OH, USA|39.13|-84.51
Hisar, India|29.15|75.72
Rāmpur, India|28.81|79.03
Yokkaichi, Japan|34.97|136.62
Yeosu, South Korea|34.76|127.66
Southend-on-Sea, United Kingdom|51.54|0.71
Morioka, Japan|39.70|141.15
Viña del Mar, Chile|-33.02|-71.55
Sumy, Ukraine|50.92|34.80
Fukushima, Japan|37.75|140.47
Galaţi, Romania|45.44|28.05
Blumenau, SC, Brazil|-26.92|-49.07
Greater Noida, India|28.50|77.54
Noida, India|28.58|77.33
Foz do Iguaçu, PR, Brazil|-25.55|-54.59
Al Hufūf, Saudi Arabia|25.36|49.59
Kākināda, India|16.96|82.24
Pānīpat, India|29.39|76.97
Semey, Kazakhstan|50.43|80.27
Makurdi, Nigeria|7.73|8.52
Wollongong, Australia|-34.42|150.89
Ponta Grossa, PR, Brazil|-25.09|-50.16
Minna, Nigeria|9.62|6.55
Białystok, Poland|53.13|23.16
Mbeya, Tanzania|-8.90|33.45
Mueang Nonthaburi, Thailand|13.86|100.51
Gumi, South Korea|36.11|128.34
Tambov, Russia|52.73|41.44
Catania, Italy|37.49|15.07
Al Mubarraz, Saudi Arabia|25.41|49.59
Bafoussam, Cameroon|5.48|10.42
Kasur, Pakistan|31.12|74.45
Utrecht, Netherlands|52.09|5.12
Xiuying, China|20.00|110.29
Paulista, PE, Brazil|-7.94|-34.87
Al Ḩillah, Iraq|32.46|44.42
Limeira, SP, Brazil|-22.56|-47.40
Parbhani, India|19.27|76.77
Victoria, Canada|48.44|-123.35
Beihai, China|21.48|109.10
Huizhou, China|23.11|114.42
Zeytinburnu, Türkiye|40.99|28.90
Tsuen Wan, Hong Kong SAR China|22.37|114.11
Ironville, KY, USA|38.46|-82.69
Meads, KY, USA|38.41|-82.71
Sétif, Algeria|36.19|5.41
Safi, Morocco|32.30|-9.24
Sinŭiju, North Korea|40.10|124.40
Huế, Vietnam|16.46|107.60
Darbhanga, India|26.15|85.90
Adapazarı, Türkiye|40.78|30.40
Sultanbeyli, Türkiye|40.96|29.27
Henderson, NV, USA|36.04|-114.98
Greensboro, NC, USA|36.07|-79.79
Viamão, RS, Brazil|-30.08|-51.02
Zagazig, Egypt|30.59|31.50
Saint Paul, MN, USA|44.94|-93.09
Kuala Terengganu, Malaysia|5.33|103.14
Ismailia, Egypt|30.60|32.27
Alto Barinas, Venezuela|8.59|-70.23
Dihok, Iraq|36.87|42.99
Karlsruhe, Germany|49.01|8.40
Port Moresby, Papua New Guinea|-9.48|147.15
Plano, TX, USA|33.02|-96.70
Ichihara, Japan|35.52|140.08
Iksan, South Korea|35.94|126.95
Nha Trang, Vietnam|12.25|109.19
Suzano, SP, Brazil|-23.54|-46.31
Alwar, India|27.56|76.63
Cainta, Philippines|14.58|121.12
Pétionville, Haiti|18.51|-72.29
Maebashi, Japan|36.40|139.08
Bilāspur, India|22.08|82.16
Logan City, Australia|-27.64|153.11
Valparaíso, Chile|-33.04|-71.63
Palu, Indonesia|-0.91|119.87
Kupang, Indonesia|-10.17|123.61
Zhytomyr, Ukraine|50.26|28.68
Newark, NJ, USA|40.74|-74.17
Itagüí, Colombia|6.18|-75.60
Nicolás Romero, Mexico|19.64|-99.31
Gebze, Türkiye|40.80|29.43
Narsingdi, Bangladesh|23.92|90.72
Batna, Algeria|35.56|6.17
Chuzhou, China|32.32|118.30
Merkezefendi, Türkiye|37.81|29.04
Ichinomiya, Japan|35.30|136.80
Tacna, Peru|-18.01|-70.25
Mingora, Pakistan|34.78|72.36
Toledo, OH, USA|41.66|-83.56
Ensenada, Mexico|31.87|-116.60
Efon-Alaaye, Nigeria|7.66|4.92
Yoshkar-Ola, Russia|56.64|47.89
Taganrog, Russia|47.24|38.90
Santa Teresa del Tuy, Venezuela|10.23|-66.66
Horlivka, Ukraine|48.34|38.05
Windsor, Canada|42.30|-83.02
Coacalco, Mexico|19.63|-99.11
Ilesa, Nigeria|7.63|4.74
Kostroma, Russia|57.77|40.93
Gijón, Spain|43.54|-5.66
Bari, Italy|41.12|16.87
Lincoln, NE, USA|40.80|-96.67
Khomeynī Shahr, Iran|32.69|51.54
Sfax, Tunisia|34.74|10.76
Nantes, France|47.22|-1.55
Cuenca, Ecuador|-2.90|-79.00
Owo, Nigeria|7.20|5.59
Bahía Blanca, Argentina|-38.72|-62.27
Sukabumi, Indonesia|-6.92|106.93
Braşov, Romania|45.65|25.61
Komsomolsk-on-Amur, Russia|50.55|137.01
Hakodate, Japan|41.78|140.74
Bab Ezzouar, Algeria|36.73|3.18
Mokolo, Cameroon|10.74|13.80
Caucaia, CE, Brazil|-3.74|-38.65
Strasbourg, France|48.58|7.75
Belfast, United Kingdom|54.60|-5.93
Kashgar, China|39.47|75.99
Ramadi, Iraq|33.42|43.31
Ichalkaranji, India|16.69|74.46
Ibaraki, Japan|34.82|135.57
Yao, Japan|34.62|135.60
Herāt, Afghanistan|34.35|62.20
Guantánamo, Cuba|20.14|-75.21
Nal’chik, Russia|43.50|43.62
Baguio, Philippines|16.42|120.59
Petrópolis, RJ, Brazil|-22.50|-43.18
Ar Rayyān, Qatar|25.29|51.42
Wiesbaden, Germany|50.08|8.25
Montería, Colombia|8.75|-75.88
Ljubljana, Slovenia|46.05|14.51
Hafar Al-Batin, Saudi Arabia|28.43|45.97
Kakogawachō-honmachi, Japan|34.77|134.83
Tasikmalaya, Indonesia|-7.33|108.22
Bijapur, India|16.82|75.72
Orlando, FL, USA|28.54|-81.38
Linyi, China|35.06|118.34
Derby, United Kingdom|52.92|-1.48
San Pedro, Philippines|14.36|121.05
Münster, Germany|51.96|7.63
Gelsenkirchen, Germany|51.51|7.10
Mokpo, South Korea|34.81|126.39
Santa Catarina, Mexico|25.67|-100.46
Russeifa, Jordan|32.02|36.05
Windhoek, Namibia|-22.56|17.08
Tshikapa, Congo - Kinshasa|-6.42|20.80
Kafr ad Dawwār, Egypt|31.13|30.13
Tokushima, Japan|34.07|134.57
Haifa, Israel|32.82|34.99
Sterlitamak, Russia|53.62|55.95
Ha'il, Saudi Arabia|27.52|41.69
Bagerhat, Bangladesh|22.66|89.79
Chengzhong, China|30.94|113.55
Wuzhou, China|23.48|111.32
Chula Vista, CA, USA|32.64|-117.08
Hulan Ergi, China|47.20|123.63
Aizawl, India|23.73|92.72
Aachen, Germany|50.78|6.08
Sumqayıt, Azerbaijan|40.59|49.67
Mantampay, Philippines|8.17|124.22
Petrozavodsk, Russia|61.78|34.35
El Daein, Sudan|11.46|26.13
Umuahia, Nigeria|5.52|7.49
Uruapan, Mexico|19.41|-102.06
Jersey City, NJ, USA|40.73|-74.08
Mianyang, China|31.47|104.68
Sivas, Türkiye|39.75|37.02
Witbank, South Africa|-25.87|29.23
Aktobe, Kazakhstan|50.28|57.21
Paraná, Argentina|-31.73|-60.53
Jālna, India|19.84|75.89
Lal Bahadur Nagar, India|17.35|78.56
Mönchengladbach, Germany|51.19|6.44
Markham, Canada|43.87|-79.27
Dewas, India|22.97|76.06
Sincelejo, Colombia|9.30|-75.40
Tongliao, China|43.61|122.27
Uberaba, MG, Brazil|-19.75|-47.93
Chandler, AZ, USA|33.31|-111.84
Fort Wayne, IN, USA|41.13|-85.13
Plymouth, United Kingdom|50.37|-4.14
Karamay, China|45.58|84.89
Aral, China|40.54|81.27
Nakuru, Kenya|-0.31|36.07
Cần Thơ, Vietnam|10.04|105.79
Augsburg, Germany|48.37|10.90
Hiratsuka, Japan|35.33|139.34
Gajuwaka, India|17.70|83.22
Jiujiang, China|29.70|116.00
Popayán, Colombia|2.44|-76.61
Najrān, Saudi Arabia|17.49|44.13
Mukalla, Yemen|14.54|49.12
Buffalo, NY, USA|42.89|-78.88
Luton, United Kingdom|51.88|-0.42
Pekalongan, Indonesia|-6.89|109.68
Cumaná, Venezuela|10.45|-64.18
Satna, India|24.58|80.83
Rio Branco, AC, Brazil|-9.97|-67.81
Durham, NC, USA|35.99|-78.90
Etāwah, India|26.78|79.02
Gómez Palacio, Mexico|25.57|-103.50
Cascavel, PR, Brazil|-24.96|-53.46
St. Petersburg, FL, USA|27.77|-82.68
L'Hospitalet de Llobregat, Spain|41.36|2.10
Ondo, Nigeria|7.09|4.84
Chimoio, Mozambique|-19.12|33.48
Irvine, CA, USA|33.67|-117.82
Espoo, Finland|60.21|24.65
Los Mochis, Mexico|25.79|-109.00
Bratsk, Russia|56.13|101.61
Pachuca de Soto, Mexico|20.12|-98.73
Tarsus, Türkiye|36.92|34.89
Laredo, TX, USA|27.51|-99.51
Sari, Iran|36.56|53.06
Durg, India|21.19|81.28
Rivne, Ukraine|50.62|26.23
Oaxaca, Mexico|17.07|-96.72
Soledad de Graciano Sánchez, Mexico|22.19|-100.94
Turpan, China|42.95|89.18
Ikot Ekpene, Nigeria|5.18|7.71
Heze, China|35.24|115.47
Yamagata, Japan|38.23|140.37
Cirebon, Indonesia|-6.71|108.56
Novo Hamburgo, RS, Brazil|-29.68|-51.13
Cox’s Bāzār, Bangladesh|21.44|92.01
Gdynia, Poland|54.52|18.53
Naihāti, India|22.89|88.42
Vitória da Conquista, BA, Brazil|-14.87|-40.84
Laohekou, China|32.39|111.67
Talcahuano, Chile|-36.72|-73.12
Richards Bay, South Africa|-28.78|32.04
Wolverhampton, United Kingdom|52.59|-2.12
El Fasher, Sudan|13.63|25.35
Woodlands, Singapore|1.44|103.79
Thiès Nones, Senegal|14.78|-16.97
Dire Dawa, Ethiopia|9.59|41.87
Floridablanca, Colombia|7.06|-73.09
Suihua, China|46.64|127.00
Barueri, SP, Brazil|-23.51|-46.88
Borūjerd, Iran|33.90|48.75
Liupanshui, China|26.59|104.83
Qarchak, Iran|35.43|51.58
Taubaté, SP, Brazil|-23.03|-45.56
Nanyang, China|32.99|112.53
San Fernando, Philippines|15.03|120.68
Morogoro, Tanzania|-6.82|37.66
Governador Valadares, MG, Brazil|-18.85|-41.95
Tirupati, India|13.64|79.42
Banda Aceh, Indonesia|5.54|95.33
Wafangdian, China|39.62|122.01
Sonīpat, India|28.99|77.02
Santa Clara, Cuba|22.41|-79.96
Iwo, Nigeria|7.64|4.18
Libertad, Philippines|8.94|125.50
Gombe, Nigeria|10.29|11.17
Āvadi, India|13.11|80.11
Praia Grande, SP, Brazil|-24.01|-46.40
Port-de-Paix, Haiti|19.94|-72.83
Niš, Serbia|43.32|21.90
Singa, Sudan|13.15|33.93
San Bernardo, Chile|-33.59|-70.70
Várzea Grande, MT, Brazil|-15.65|-56.13
Porto, Portugal|41.15|-8.61
Volta Redonda, RJ, Brazil|-22.52|-44.10
Navotas, Philippines|14.67|120.95
Kropyvnytskyi, Ukraine|48.51|32.26
Santa Maria, RS, Brazil|-29.68|-53.81
Lubbock, TX, USA|33.58|-101.86
Madison, WI, USA|43.07|-89.40
Tehuacán, Mexico|18.46|-97.40
Fukui-shi, Japan|36.06|136.22
Kamianske, Ukraine|48.51|34.60
Montpellier, France|43.61|3.88
Jimeta, Nigeria|9.28|12.46
Częstochowa, Poland|50.80|19.12
Tiruvottiyūr, India|13.16|80.30
Palmira, Colombia|3.54|-76.30
Bukhara, Uzbekistan|39.77|64.43
City of Westminster, United Kingdom|51.50|-0.14
Gilbert, AZ, USA|33.35|-111.79
Saugor, India|23.84|78.74
Udon Thani, Thailand|17.42|102.79
Chemnitz, Germany|50.84|12.93
Ica, Peru|-14.07|-75.73
Orsk, Russia|51.20|58.57
Vanderbijlpark, South Africa|-26.71|27.84
San Cristóbal, Venezuela|7.77|-72.22
Mito, Japan|36.35|140.45
Norfolk, VA, USA|36.85|-76.29
Rizhao, China|35.43|119.46
Southampton, United Kingdom|50.90|-1.40
Kyain Seikgyi Township, Myanmar (Burma)|15.82|98.25
A Coruña, Spain|43.37|-8.40
Mau, India|25.94|83.56
Shimonoseki, Japan|33.95|130.95
Juliaca, Peru|-15.50|-70.13
Ji’an, China|27.12|114.98
Gorgān, Iran|36.84|54.44
Nizhnevartovsk, Russia|60.93|76.55
Braunschweig, Germany|52.27|10.53
Hebi, China|35.90|114.19
Bago, Myanmar (Burma)|17.34|96.48
Bihār Sharīf, India|25.20|85.52
Baruta, Venezuela|10.43|-66.88
Merlo, Argentina|-34.67|-58.73
Trabzon, Türkiye|41.01|39.73
Jessore, Bangladesh|23.17|89.21
Manisa, Türkiye|38.61|27.43
Louisville, KY, USA|38.25|-85.76
Santa Luzia, MG, Brazil|-19.77|-43.85
Gunsan, South Korea|35.98|126.71
Wŏnju, South Korea|37.35|127.95
Musaffah, United Arab Emirates|24.36|54.48
Angarsk, Russia|52.54|103.89
Hāpur, India|28.73|77.78
Bathinda, India|30.21|74.94
Deir ez-Zor, Syria|35.34|40.14
Huayin, China|34.57|110.07
Berbera, Somalia|10.44|45.01
Ojo de Agua, Mexico|19.68|-99.01
Gatineau, Canada|45.48|-75.70
Yibin, China|28.76|104.64
Neuquén, Argentina|-38.95|-68.06
Tacloban, Philippines|11.24|125.00
Novorossiysk, Russia|44.72|37.77
Reno, NV, USA|39.53|-119.81
Aswan, Egypt|24.09|32.90
Winston-Salem, NC, USA|36.10|-80.24
Farrukhābād, India|27.39|79.58
Sancaktepe, Türkiye|41.00|29.23
Takasaki, Japan|36.33|139.02
Anantapur, India|14.68|77.61
Buenaventura, Colombia|3.88|-77.03
Lankaran, Azerbaijan|38.75|48.85
Glendale, AZ, USA|33.54|-112.19
Fuji, Japan|35.17|138.68
Khimki, Russia|55.90|37.43
Blackpool, United Kingdom|53.82|-3.05
Xiantao, China|30.37|113.44
Hachinohe, Japan|40.50|141.50
Vaughan, Canada|43.84|-79.50
Gravataí, RS, Brazil|-29.94|-50.99
Neyagawa, Japan|34.77|135.63
Magdalena Contreras, Mexico|19.33|-99.21
Nāgarpur, Bangladesh|24.06|89.88
Kurume, Japan|33.32|130.52
Balıkesir, Türkiye|39.65|27.89
Temuco, Chile|-38.74|-72.60
Krefeld, Germany|51.34|6.55
Seeb, Oman|23.67|58.19
Århus, Denmark|56.16|10.21
Sasebo, Japan|33.17|129.73
Batangas, Philippines|13.76|121.06
Al Jubayl, Saudi Arabia|27.02|49.62
Pathein, Myanmar (Burma)|16.78|94.73
Tegal, Indonesia|-6.87|109.14
Hialeah, FL, USA|25.86|-80.28
Djougou, Benin|9.71|1.67
Sylhet, Bangladesh|24.90|91.87
Garland, TX, USA|32.91|-96.64
Ratlām, India|23.33|75.04
Scottsdale, AZ, USA|33.51|-111.90
Irving, TX, USA|32.81|-96.95
Košice, Slovakia|48.71|21.26
Chernivtsi, Ukraine|48.29|25.94
Dera Ghazi Khan, Pakistan|30.05|70.64
Coatzacoalcos, Mexico|18.15|-94.44
Yuci, China|37.68|112.73
Sant Martí, Spain|41.42|2.20
Sahiwal, Pakistan|30.67|73.10
Ternopil, Ukraine|49.55|25.59
Gasteiz / Vitoria, Spain|42.85|-2.67
Yakutsk, Russia|62.03|129.73
Chesapeake, VA, USA|36.82|-76.27
Caruaru, PE, Brazil|-8.28|-35.98
Qinā, Egypt|26.16|32.73
Boa Vista, RR, Brazil|2.82|-60.67
Kediri, Indonesia|-7.82|112.02
Georgetown, Guyana|6.80|-58.16
Ramagundam, India|18.75|79.47
Kismayo, Somalia|-0.36|42.55
Ibb, Yemen|13.97|44.18
Türkmenabat, Turkmenistan|39.07|63.58
North Las Vegas, NV, USA|36.20|-115.12
Granada, Spain|37.19|-3.61
Nizhnekamsk, Russia|55.64|51.82
Porto-Novo, Benin|6.50|2.60
Halle (Saale), Germany|51.48|11.98
Kitchener, Canada|43.43|-80.51
Centurion, South Africa|-25.86|28.19
Magugpo Poblacion, Philippines|7.45|125.80
Dzerzhinsk, Russia|56.24|43.46
Takoradi, Ghana|4.90|-1.76
Kiel, Germany|54.32|10.13
Linfen, China|36.09|111.52
Fremont, CA, USA|37.55|-121.99
Beni, Congo - Kinshasa|0.49|29.47
Bordeaux, France|44.84|-0.58
Gangānagar, India|29.92|73.87
Chigasaki, Japan|35.34|139.40
Gent, Belgium|51.05|3.72
Taytay, Philippines|14.56|121.13
Sōka, Japan|35.84|139.80
Ngaoundéré, Cameroon|7.33|13.58
Suncheon, South Korea|34.95|127.49
Sejong, South Korea|36.59|127.29
José C. Paz, Argentina|-34.52|-58.77
Syktyvkar, Russia|61.66|50.81
Elche, Spain|38.26|-0.70
Marka, Somalia|1.72|44.77
Nukus, Uzbekistan|42.45|59.61
Quilmes, Argentina|-34.73|-58.26
Ḩalwān, Egypt|29.84|31.30
Atani, Nigeria|6.01|6.75
Milton Keynes, United Kingdom|52.04|-0.76
Magdeburg, Germany|52.13|11.63
Rio Verde, GO, Brazil|-17.80|-50.93
Nawabshah, Pakistan|26.24|68.40
Tripoli, Lebanon|34.43|35.84
Bharatpur, India|27.22|77.49
Longueuil, Canada|45.53|-73.52
Atsugi, Japan|35.44|139.37
Croix-des-Bouquets, Haiti|18.58|-72.23
Uitenhage, South Africa|-33.76|25.40
Ploieşti, Romania|44.95|26.02
Sungai Petani, Malaysia|5.65|100.49
Binjai, Indonesia|3.60|98.49
Lucena, Philippines|13.93|121.62
Ipatinga, MG, Brazil|-19.47|-42.54
Karīmnagar, India|18.44|79.13
Baton Rouge, LA, USA|30.44|-91.19
Rạch Giá, Vietnam|10.01|105.08
Lille, France|50.63|3.06
Miri, Malaysia|4.40|113.99
Ciudad Lineal, Spain|40.45|-3.65
Bexley, United Kingdom|51.44|0.15
Sumaré, SP, Brazil|-22.82|-47.27
Damanhūr, Egypt|31.03|30.47
Nassau, Bahamas|25.06|-77.34
San Lorenzo, Paraguay|-25.34|-57.51
Iquique, Chile|-20.21|-70.15
Kremenchuk, Ukraine|49.07|33.42
Puducherry, India|11.93|79.83
Sosnowiec, Poland|50.29|19.10
Al Minyā, Egypt|28.09|30.76
Staryy Oskol, Russia|51.30|37.84
Liaocheng, China|36.46|115.98
Gusau, Nigeria|12.17|6.66
Radom, Poland|51.40|21.15
Pilar, Argentina|-34.46|-58.91
Shrīrāmpur, India|22.75|88.34
Sabzevar, Iran|36.21|57.68
Huambo, Angola|-12.78|15.74
Groznyy, Russia|43.31|45.69
Geelong, Australia|-38.15|144.36
Rāichūr, India|16.21|77.36
Huanggang, China|23.68|117.00
Quthbullapur, India|17.50|78.46
Mubi, Nigeria|10.27|13.27
Bukavu, Congo - Kinshasa|-2.49|28.84
Lexington, KY, USA|37.99|-84.48
Juazeiro do Norte, CE, Brazil|-7.21|-39.32
Mymensingh, Bangladesh|24.76|90.41
Karnāl, India|29.69|76.98
Roodepoort, South Africa|-26.16|27.87
Tanga, Tanzania|-5.07|39.10
Jingling, China|30.65|113.10
Sucre, Bolivia|-19.03|-65.26
Nacala, Mozambique|-14.56|40.69
Ashdod, Israel|31.79|34.65
Minamirinkan, Japan|35.50|139.44
Oviedo, Spain|43.36|-5.84
Paramaribo, Suriname|5.87|-55.17
Adıyaman, Türkiye|37.76|38.28
Arrah, India|25.56|84.66
Okara, Pakistan|30.81|73.45
Nārāyanganj, Bangladesh|23.61|90.50
Tongchuanshi, China|35.07|109.08
Imphal, India|24.81|93.94
Najafābād, Iran|32.63|51.37
Paradise, NV, USA|36.10|-115.15
Qarshi, Uzbekistan|38.86|65.79
Gosāba, India|22.17|88.80
Puerto Princesa, Philippines|9.74|118.74
Xintai, China|35.90|117.75
Santa Cruz de Tenerife, Spain|28.47|-16.25
Haeju, North Korea|38.04|125.71
Graz, Austria|47.07|15.45
Ikire, Nigeria|7.37|4.19
Embu, SP, Brazil|-23.65|-46.85
Formosa, Argentina|-26.18|-58.17
Shakhty, Russia|47.71|40.21
Blagoveshchensk, Russia|50.28|127.54
Olongapo, Philippines|14.83|120.28
Banja Luka, Bosnia & Herzegovina|44.78|17.19
Neyshābūr, Iran|36.21|58.80
Wuxue, China|29.85|115.55
Babruysk, Belarus|53.14|29.22
Rishon LeẔiyyon, Israel|31.97|34.79
Campeche, Mexico|19.84|-90.53
Richmond, VA, USA|37.55|-77.46
Cabanatuan City, Philippines|15.49|120.97
Mirzāpur, India|25.14|82.57
Messina, Italy|38.19|15.55
Dehiwala-Mount Lavinia, Sri Lanka|6.84|79.87
Takarazuka, Japan|34.80|135.36
Kharagpur, India|22.34|87.33
Dhanbād, India|23.80|86.44
Tanjore, India|10.79|79.14
Badalona, Spain|41.45|2.25
Ageoshimo, Japan|35.97|139.61
Binangonan, Philippines|14.46|121.19
Oberhausen, Germany|51.48|6.86
Chon Buri, Thailand|13.36|100.98
Verona, Italy|45.43|10.98
Prokop’yevsk, Russia|53.91|86.72
Eldoret, Kenya|0.52|35.27
Wuhai, China|39.68|106.82
Bertoua, Cameroon|4.58|13.68
Imperatriz, MA, Brazil|-5.53|-47.49
San Pedro de Macorís, Dominican Republic|18.45|-69.31
Amarnāth, India|19.20|73.17
Taiping, Malaysia|4.85|100.73
Alor Setar, Malaysia|6.12|100.36
Purwokerto, Indonesia|-7.42|109.23
Colombo, PR, Brazil|-25.29|-49.22
Jamaica, NY, USA|40.69|-73.81
Rybinsk, Russia|58.04|38.84
Hobart, Australia|-42.88|147.33
Santa Rosa, Philippines|14.31|121.11
Kisumu, Kenya|-0.10|34.76
San Bernardino, CA, USA|34.11|-117.29
Imus, Philippines|14.43|120.94
Freiburg, Germany|48.00|7.85
Northampton, United Kingdom|52.25|-0.88
Purwakarta, Indonesia|-6.56|107.44
Zelenograd, Russia|55.98|37.18
Archway, United Kingdom|51.57|-0.13
Mirpur Khas, Pakistan|25.53|69.01
Daloa, Côte d’Ivoire|6.88|-6.45
Mek'ele, Ethiopia|13.50|39.48
Biysk, Russia|52.54|85.21
Concepción, Chile|-36.83|-73.05
Novi Sad, Serbia|45.25|19.84
Monclova, Mexico|26.91|-101.42
Mucumpiz, Venezuela|8.42|-71.13
La Paz, Mexico|24.14|-110.30
Velikiy Novgorod, Russia|58.52|31.27
Owerri, Nigeria|5.48|7.03
Shagamu, Nigeria|6.85|3.65
Taboão da Serra, SP, Brazil|-23.63|-46.79
Nazrēt, Ethiopia|8.55|39.27
Nāgercoil, India|8.18|77.43
Lutsk, Ukraine|50.76|25.34
Bergen, Norway|60.39|5.32
Brăila, Romania|45.27|27.97
Naz̧arābād, Iran|35.95|50.61
Guangyuan, China|32.44|105.82
Būkān, Iran|36.52|46.21
Spokane, WA, USA|47.66|-117.43
Norwich, United Kingdom|52.63|1.30
Jacareí, SP, Brazil|-23.31|-45.97
Chōfu, Japan|35.66|139.55
Loa Janan, Indonesia|-0.58|117.10
Rancagua, Chile|-34.17|-70.74
Mokotów, Poland|52.19|21.03
Nogales, Mexico|31.31|-110.94
Birmingham, AL, USA|33.52|-86.80
Bukit Mertajam, Malaysia|5.36|100.47
Lipa City, Philippines|13.94|121.16
Marília, SP, Brazil|-22.21|-49.95
Lübeck, Germany|53.87|10.69
Sepang, Malaysia|2.69|101.75
Cartagena, Spain|37.61|-0.99
Esenyurt, Türkiye|41.03|28.68
Modesto, CA, USA|37.64|-121.00
Kırıkkale, Türkiye|39.85|33.51
Hailar, China|49.20|119.70
Terrassa, Spain|41.57|2.02
Abha, Saudi Arabia|18.22|42.51
Tarhuna, Libya|32.44|13.63
Idkū, Egypt|31.31|30.30
Matsumoto, Japan|36.23|137.97
Daliang, China|22.84|113.25
Qui Nhon, Vietnam|13.78|109.22
Des Moines, IA, USA|41.60|-93.61
Pāli, India|25.77|73.32
Arroyo Naranjo, Cuba|23.04|-82.38
Bogra, Bangladesh|24.85|89.37
Kostanay, Kazakhstan|53.21|63.62
Antakya, Türkiye|36.21|36.16
Rochester, NY, USA|43.15|-77.62
Chuncheon, South Korea|37.87|127.73
Vũng Tàu, Vietnam|10.35|107.08
Eindhoven, Netherlands|51.44|5.48
Pematangsiantar, Indonesia|2.96|99.07
Kanggye, North Korea|40.97|126.59
Presidente Prudente, SP, Brazil|-22.13|-51.39
Sanming, China|26.25|117.62
Sohag, Egypt|26.56|31.69
Rennes, France|48.11|-1.67
São Leopoldo, RS, Brazil|-29.76|-51.15
Ijebu-Ode, Nigeria|6.82|3.92
Yamunānagar, India|30.13|77.28
Nakhon Ratchasima, Thailand|14.97|102.10
Toruń, Poland|53.01|18.60
Oruro, Bolivia|-17.98|-67.15
Kielce, Poland|50.87|20.63
Rewa, India|24.53|81.29
La Romana, Dominican Republic|18.43|-68.97
Gaborone, Botswana|-24.65|25.91
Hangu, China|39.25|117.79
Maryvale, AZ, USA|33.50|-112.18
Tacoma, WA, USA|47.25|-122.44
Lobito, Angola|-12.36|13.54
Ciputat, Indonesia|-6.24|106.70
Sirjan, Iran|29.45|55.68
Arlington, VA, USA|38.88|-77.10
San Pablo, Philippines|14.07|121.33
Jerez de la Frontera, Spain|36.69|-6.14
Fontana, CA, USA|34.09|-117.44
Oxnard, CA, USA|34.20|-119.18
Ciampea, Indonesia|-6.55|106.70
Kasukabe, Japan|35.98|139.75
Oradea, Romania|47.05|21.92
Annaba, Algeria|36.90|7.77
Sabadell, Spain|41.54|2.11
Móstoles, Spain|40.32|-3.86
Toamasina, Madagascar|-18.15|49.40
Dinājpur, Bangladesh|25.63|88.64
Buenavista, Mexico|19.61|-99.17
Itabuna, BA, Brazil|-14.79|-39.28
Kishiwada, Japan|34.47|135.37
São Carlos, SP, Brazil|-22.02|-47.89
Linz, Austria|48.31|14.29
Alcalá de Henares, Spain|40.48|-3.36
Gaoping, China|30.78|106.10
Numazu, Japan|35.10|138.87
Ivano-Frankivsk, Ukraine|48.92|24.71
Moreno Valley, CA, USA|33.94|-117.23
Secunderabad, India|17.50|78.54
Jōetsu, Japan|37.15|138.24
Debrecen, Hungary|47.53|21.62
Bīdar, India|17.91|77.52
Padova, Italy|45.41|11.89
Las Tunas, Cuba|20.96|-76.95
Sa Dec, Vietnam|10.29|105.76
Hortolândia, SP, Brazil|-22.86|-47.22
Bayamón, Puerto Rico|18.40|-66.16
Daqing, China|46.58|125.00
Puerto Vallarta, Mexico|20.62|-105.23
Agartala, India|23.84|91.28
Erfurt, Germany|50.98|11.03
Monghyr, India|25.37|86.47
Edéa, Cameroon|3.80|10.13
Odawara, Japan|35.26|139.16
Atsiaman, Ghana|5.70|-0.33
Osmaniye, Türkiye|37.07|36.25
Burnaby, Canada|49.27|-122.95
Bābol, Iran|36.55|52.68
Burhānpur, India|21.31|76.23
Tampere, Finland|61.50|23.79
Tapachula, Mexico|14.90|-92.26
Yiyang, China|28.59|112.33
Çorlu, Türkiye|41.16|27.80
Linxia Chengguanzhen, China|35.60|103.21
Barisāl, Bangladesh|22.70|90.37
Cileungsir, Indonesia|-6.39|106.96
Nadiād, India|22.69|72.86
Mossoró, RN, Brazil|-5.19|-37.34
Pskov, Russia|57.81|28.35
Fayetteville, NC, USA|35.05|-78.88
Yuncheng, China|35.02|110.99
Al Khums, Libya|32.65|14.26
Huntington Beach, CA, USA|33.66|-118.00
Chiniot, Pakistan|31.72|72.98
Itapevi, SP, Brazil|-23.55|-46.93
Chāpra, India|25.78|84.75
Rengasdengklok, Indonesia|-6.16|107.30
Sete Lagoas, MG, Brazil|-19.47|-44.25
La Pintana, Chile|-33.58|-70.63
Yonkers, NY, USA|40.93|-73.90
Glendale, CA, USA|34.14|-118.26
Chiang Mai, Thailand|18.79|98.98
Petropavl, Kazakhstan|54.87|69.15
Cabimas, Venezuela|10.40|-71.45
Dindigul, India|10.37|77.98
Aurora, IL, USA|41.76|-88.32
Montgomery, AL, USA|32.37|-86.30
Columbus, GA, USA|32.46|-84.99
Nicosia, Cyprus|35.18|33.36
Santo Domingo de los Colorados, Ecuador|-0.25|-79.18
Jalālābād, Afghanistan|34.43|70.45
Ugep, Nigeria|5.81|8.08
Yanbu, Saudi Arabia|24.09|38.06
Charleroi, Belgium|50.41|4.44
São José, SC, Brazil|-28.21|-49.16
Ladner, Canada|49.09|-123.08
New Cairo, Egypt|30.03|31.47
Sumedang, Indonesia|-6.86|107.92
Petaẖ Tiqwa, Israel|32.09|34.89
Panchkula, India|30.69|76.85
Thika, Kenya|-1.03|37.07
Osh, Kyrgyzstan|40.53|72.80
Oral, Kazakhstan|51.23|51.37
Az Zāwīyah, Libya|32.76|12.73
Salé Al Jadida, Morocco|34.00|-6.74
Chakwama, Nigeria|11.56|9.66
Pokhara, Nepal|28.27|83.97
Shahkot, Pakistan|31.57|73.49
Palmas, TO, Brazil|-10.17|-48.33
Parauapebas, PA, Brazil|-6.07|-49.90
Americana, SP, Brazil|-22.74|-47.33
Petrolina, PE, Brazil|-9.40|-40.50
Divinópolis, MG, Brazil|-20.14|-44.89
Maracanaú, CE, Brazil|-3.88|-38.63
Planaltina, DF, Brazil|-15.62|-47.65
Santarém, PA, Brazil|-2.44|-54.71
Camaçari, BA, Brazil|-12.70|-38.32
Santa Bárbara d'Oeste, SP, Brazil|-22.75|-47.41
Rio Grande, RS, Brazil|-32.03|-52.10
Cachoeiro de Itapemirim, ES, Brazil|-20.85|-41.11
Itaboraí, RJ, Brazil|-22.74|-42.86
Rio Claro, SP, Brazil|-22.41|-47.56
Indaiatuba, SP, Brazil|-23.09|-47.21
Passo Fundo, RS, Brazil|-28.26|-52.41
Cotia, SP, Brazil|-23.60|-46.92
Francisco Morato, SP, Brazil|-23.28|-46.75
Araçatuba, SP, Brazil|-21.21|-50.43
Araraquara, SP, Brazil|-21.79|-48.18
Ferraz de Vasconcelos, SP, Brazil|-23.54|-46.37
Arapiraca, AL, Brazil|-9.75|-36.66
Lages, SC, Brazil|-27.82|-50.33
Barra Mansa, RJ, Brazil|-22.54|-44.17
Nossa Senhora do Socorro, SE, Brazil|-10.86|-37.13
Dourados, MS, Brazil|-22.22|-54.81
Criciúma, SC, Brazil|-28.68|-49.37
Chapecó, SC, Brazil|-27.10|-52.62
Barreiras, BA, Brazil|-12.15|-44.99
Sobral, CE, Brazil|-3.69|-40.35
Itajaí, SC, Brazil|-26.91|-48.66
Ilhéus, BA, Brazil|-14.79|-39.04
Angra dos Reis, RJ, Brazil|-23.01|-44.32
Nova Friburgo, RJ, Brazil|-22.28|-42.53
Rondonópolis, MT, Brazil|-16.47|-54.64
Itapecerica da Serra, SP, Brazil|-23.72|-46.85
Guarapuava, PR, Brazil|-25.39|-51.47
Parnamirim, RN, Brazil|-5.92|-35.26
Caxias, MA, Brazil|-4.86|-43.36
Nilópolis, RJ, Brazil|-22.81|-43.41
Poços de Caldas, MG, Brazil|-21.79|-46.56
Marabá, PA, Brazil|-5.38|-49.13
Luziânia, GO, Brazil|-16.25|-47.95
Cabo, PE, Brazil|-8.28|-35.03
Macaé, RJ, Brazil|-22.38|-41.78
Ibirité, MG, Brazil|-20.02|-44.06
Lauro de Freitas, BA, Brazil|-12.89|-38.33
Paranaguá, PR, Brazil|-25.52|-48.53
Parnaíba, PI, Brazil|-2.90|-41.78
Itu, SP, Brazil|-23.26|-47.30
Castanhal, PA, Brazil|-1.29|-47.93
São Caetano do Sul, SP, Brazil|-23.62|-46.55
Queimados, RJ, Brazil|-22.72|-43.56
Pindamonhangaba, SP, Brazil|-22.92|-45.46
Sapucaia, RS, Brazil|-29.83|-51.15
Jaraguá do Sul, SC, Brazil|-26.49|-49.07
Mogi Guaçu, SP, Brazil|-22.37|-46.95
Jequié, BA, Brazil|-13.86|-40.09
Itapetininga, SP, Brazil|-23.59|-48.05
Patos de Minas, MG, Brazil|-18.58|-46.52
Bragança Paulista, SP, Brazil|-22.95|-46.54
Timon, MA, Brazil|-5.09|-42.84
São José dos Pinhais, PR, Brazil|-25.53|-49.21
Teresópolis, RJ, Brazil|-22.42|-42.98
Uruguaiana, RS, Brazil|-29.75|-57.09
Porto Seguro, BA, Brazil|-16.45|-39.06
Alagoinhas, BA, Brazil|-12.14|-38.42
Palhoça, SC, Brazil|-27.65|-48.67
Barbacena, MG, Brazil|-21.23|-43.77
Cachoeirinha, RS, Brazil|-29.95|-51.09
Santa Rita, PB, Brazil|-7.11|-34.98
Toledo, PR, Brazil|-24.71|-53.74
Jaú, SP, Brazil|-22.30|-48.56
Cubatão, SP, Brazil|-23.89|-46.43
Pinhais, PR, Brazil|-25.44|-49.19
Simões Filho, BA, Brazil|-12.78|-38.40
Varginha, MG, Brazil|-21.55|-45.43
Sinop, MT, Brazil|-11.86|-55.50
Pouso Alegre, MG, Brazil|-22.23|-45.94
Eunápolis, BA, Brazil|-16.38|-39.58
Botucatu, SP, Brazil|-22.89|-48.45
Jandira, SP, Brazil|-23.53|-46.90
Ribeirão Pires, SP, Brazil|-23.71|-46.41
Conselheiro Lafaiete, MG, Brazil|-20.66|-43.79
Resende, RJ, Brazil|-22.47|-44.45
Araucária, PR, Brazil|-25.59|-49.41
Atibaia, SP, Brazil|-23.12|-46.55
Várzea Paulista, SP, Brazil|-23.21|-46.83
Garanhuns, PE, Brazil|-8.88|-36.50
Araruama, RJ, Brazil|-22.87|-42.34
Catanduva, SP, Brazil|-21.14|-48.97
Franco da Rocha, SP, Brazil|-23.32|-46.73
Cabo Frio, RJ, Brazil|-22.89|-42.03
Ji Paraná, RO, Brazil|-10.89|-61.95
Araras, SP, Brazil|-22.36|-47.38
Poá, SP, Brazil|-23.53|-46.34
Vitória de Santo Antão, PE, Brazil|-8.12|-35.29
Umuarama, PR, Brazil|-23.77|-53.33
Apucarana, PR, Brazil|-23.55|-51.46
Santa Cruz do Sul, RS, Brazil|-29.72|-52.43
Guaratinguetá, SP, Brazil|-22.82|-45.19
Linhares, ES, Brazil|-19.39|-40.07
Araguaína, TO, Brazil|-7.19|-48.21
Esmeraldas, MG, Brazil|-19.76|-44.31
Birigui, SP, Brazil|-21.29|-50.34
Assis, SP, Brazil|-22.66|-50.41
Barretos, SP, Brazil|-20.56|-48.57
Colatina, ES, Brazil|-19.54|-40.63
Teófilo Otoni, MG, Brazil|-17.86|-41.51
Guaíba, RS, Brazil|-30.11|-51.33
Guarapari, ES, Brazil|-20.67|-40.50
Coronel Fabriciano, MG, Brazil|-19.52|-42.63
Itaguaí, RJ, Brazil|-22.85|-43.78
Rio das Ostras, RJ, Brazil|-22.53|-41.95
Itabira, MG, Brazil|-19.62|-43.23
Votorantim, SP, Brazil|-23.55|-47.44
Sertãozinho, SP, Brazil|-21.14|-47.99
Santana de Parnaíba, SP, Brazil|-23.44|-46.92
Bagé, RS, Brazil|-31.33|-54.11
Passos, MG, Brazil|-20.72|-46.61
Salto, SP, Brazil|-23.20|-47.29
Ubá, MG, Brazil|-21.12|-42.94
Ourinhos, SP, Brazil|-22.98|-49.87
Trindade, GO, Brazil|-16.65|-49.49
Arapongas, PR, Brazil|-23.42|-51.42
Araguari, MG, Brazil|-18.65|-48.19
Corumbá, MS, Brazil|-19.01|-57.65
Erechim, RS, Brazil|-27.63|-52.28
Japeri, RJ, Brazil|-22.64|-43.65
Vespasiano, MG, Brazil|-19.69|-43.92
Campo Largo, PR, Brazil|-25.46|-49.53
Tatuí, SP, Brazil|-23.36|-47.86
Patos, PB, Brazil|-7.02|-37.28
Timóteo, MG, Brazil|-19.58|-42.65
Muriaé, MG, Brazil|-21.13|-42.37
Cambé, PR, Brazil|-23.28|-51.28
Bayeux, PB, Brazil|-7.13|-34.93
Bento Gonçalves, RS, Brazil|-29.17|-51.52
Caraguatatuba, SP, Brazil|-23.62|-45.41
Itanhaém, SP, Brazil|-24.18|-46.79
Santana do Livramento, RS, Brazil|-30.89|-55.53
Almirante Tamandaré, PR, Brazil|-25.32|-49.31
Planaltina, GO, Brazil|-15.45|-47.61
Crato, CE, Brazil|-7.23|-39.41
Valinhos, SP, Brazil|-22.97|-47.00
São Lourenço da Mata, PE, Brazil|-8.00|-35.02
Nova Lima, MG, Brazil|-19.99|-43.85
Brusque, SC, Brazil|-27.10|-48.91
Barra do Piraí, RJ, Brazil|-22.47|-43.83
Alegrete, RS, Brazil|-29.78|-55.79
Caieiras, SP, Brazil|-23.36|-46.74
Barra do Corda, MA, Brazil|-5.51|-45.24
Igarassu, PE, Brazil|-7.83|-34.91
Paulo Afonso, BA, Brazil|-9.41|-38.21
Ituiutaba, MG, Brazil|-18.97|-49.46
Esteio, RS, Brazil|-29.86|-51.18
Sarandi, PR, Brazil|-23.44|-51.87
Itaperuna, RJ, Brazil|-21.20|-41.89
Santana, AP, Brazil|-0.06|-51.18
Codó, MA, Brazil|-4.46|-43.89
Araxá, MG, Brazil|-19.59|-46.94
Redenção, PA, Brazil|-8.03|-50.03
Abreu e Lima, PE, Brazil|-7.91|-34.90
Itajubá, MG, Brazil|-22.43|-45.45
Lavras, MG, Brazil|-21.25|-45.00
Avaré, SP, Brazil|-23.10|-48.93
Formosa, GO, Brazil|-15.54|-47.33
Leme, SP, Brazil|-22.19|-47.39
Cruzeiro do Sul, AC, Brazil|-7.63|-72.68
Itumbiara, GO, Brazil|-18.42|-49.22
Maricá, RJ, Brazil|-22.92|-42.82
Ubatuba, SP, Brazil|-23.43|-45.07
Três Lagoas, MS, Brazil|-20.79|-51.70
São João del Rei, MG, Brazil|-21.14|-44.26
Mogi Mirim, SP, Brazil|-22.43|-46.96
Abaetetuba, PA, Brazil|-1.72|-48.88
São Bento do Sul, SC, Brazil|-26.25|-49.38
Itaúna, MG, Brazil|-20.08|-44.58
São Mateus, ES, Brazil|-18.72|-39.86
Jataí, GO, Brazil|-17.88|-51.72
São João da Boa Vista, SP, Brazil|-21.97|-46.80
Lorena, SP, Brazil|-22.73|-45.12
Santa Cruz do Capibaribe, PE, Brazil|-7.96|-36.20
São Sebastião, SP, Brazil|-23.76|-45.41
Tucuruí, PA, Brazil|-3.77|-49.68
Embu Guaçu, SP, Brazil|-23.83|-46.81
Sapiranga, RS, Brazil|-29.64|-51.01
Pará de Minas, MG, Brazil|-19.86|-44.61
Campo Mourão, PR, Brazil|-24.04|-52.38
Cachoeira do Sul, RS, Brazil|-30.04|-52.89
Santo Antônio de Jesus, BA, Brazil|-12.97|-39.26
Paranavaí, PR, Brazil|-23.07|-52.47
João Monlevade, MG, Brazil|-19.81|-43.17
Matão, SP, Brazil|-21.60|-48.37
Bacabal, MA, Brazil|-4.29|-44.79
Caçapava, SP, Brazil|-23.10|-45.71
Arujá, SP, Brazil|-23.40|-46.32
Cruzeiro, SP, Brazil|-22.57|-44.97
Patrocínio, MG, Brazil|-18.94|-46.99
Três Rios, RJ, Brazil|-22.12|-43.21
Bebedouro, SP, Brazil|-20.95|-48.48
São Cristóvão, SE, Brazil|-11.01|-37.21
Alfenas, MG, Brazil|-21.43|-45.95
Ijuí, RS, Brazil|-28.39|-53.91
Altamira, PA, Brazil|-3.20|-52.21
Paracatu, MG, Brazil|-17.22|-46.87
Carpina, PE, Brazil|-7.85|-35.25
Iguatu, CE, Brazil|-6.36|-39.30
Votuporanga, SP, Brazil|-20.42|-49.97
Paragominas, PA, Brazil|-2.97|-47.48
Lins, SP, Brazil|-21.68|-49.74
Jaboticabal, SP, Brazil|-21.25|-48.32
Viçosa, MG, Brazil|-20.75|-42.88
São Sebastião do Paraíso, MG, Brazil|-20.92|-46.99
Balsas, MA, Brazil|-7.53|-46.04
Itatiba, SP, Brazil|-23.01|-46.84
Santa Inês, MA, Brazil|-3.67|-45.38
Tubarão, SC, Brazil|-28.47|-49.01
Pato Branco, PR, Brazil|-26.23|-52.67
Paulínia, SP, Brazil|-22.76|-47.15
Lajeado, RS, Brazil|-29.47|-51.96
Cruz Alta, RS, Brazil|-28.64|-53.61
Aquiraz, CE, Brazil|-3.90|-38.39
Itacoatiara, AM, Brazil|-3.14|-58.44
Gurupi, TO, Brazil|-11.73|-49.07
Itaituba, PA, Brazil|-4.28|-55.98
Santo Ângelo, RS, Brazil|-28.30|-54.26
Parintins, AM, Brazil|-2.63|-56.74
Curvelo, MG, Brazil|-18.76|-44.43
Itabaiana, SE, Brazil|-10.69|-37.43
Caçador, SC, Brazil|-26.78|-51.02
Ouro Preto, MG, Brazil|-20.39|-43.51
Caldas Novas, GO, Brazil|-17.74|-48.63
Irecê, BA, Brazil|-11.30|-41.86
Catalão, GO, Brazil|-18.17|-47.95
Três Corações, MG, Brazil|-21.70|-45.25
Rio Largo, AL, Brazil|-9.48|-35.85
Valença, BA, Brazil|-13.37|-39.07
Vilhena, RO, Brazil|-12.74|-60.15
Peruíbe, SP, Brazil|-24.32|-47.00
Itapeva, SP, Brazil|-23.98|-48.88
Cataguases, MG, Brazil|-21.39|-42.70
Saquarema, RJ, Brazil|-22.92|-42.51
Tupã, SP, Brazil|-21.93|-50.51
Fernandópolis, SP, Brazil|-20.28|-50.25
Senador Canedo, GO, Brazil|-16.71|-49.09
Itapira, SP, Brazil|-22.44|-46.82
Gravatá, PE, Brazil|-8.20|-35.56
Valença, RJ, Brazil|-22.25|-43.70
Pirassununga, SP, Brazil|-22.00|-47.43
Unaí, MG, Brazil|-16.36|-46.91
Caratinga, MG, Brazil|-19.79|-42.14
Itapetinga, BA, Brazil|-15.25|-40.25
Mococa, SP, Brazil|-21.47|-47.00
São Borja, RS, Brazil|-28.66|-56.00
Carazinho, RS, Brazil|-28.28|-52.79
Santa Rosa, RS, Brazil|-27.87|-54.48
Telêmaco Borba, PR, Brazil|-24.32|-50.62
Guanambi, BA, Brazil|-14.22|-42.78
Aracruz, ES, Brazil|-19.82|-40.27
Ariquemes, RO, Brazil|-9.91|-63.04
Farroupilha, RS, Brazil|-29.23|-51.35
Francisco Beltrão, PR, Brazil|-26.08|-53.05
Picos, PI, Brazil|-7.08|-41.47
Lençóis Paulista, SP, Brazil|-22.60|-48.80
Bragança, PA, Brazil|-1.05|-46.77
Arcoverde, PE, Brazil|-8.42|-37.05
Vacaria, RS, Brazil|-28.51|-50.93
Cajamar, SP, Brazil|-23.36|-46.88
Janaúba, MG, Brazil|-15.80|-43.31
Vinhedo, SP, Brazil|-23.03|-46.98
Formiga, MG, Brazil|-20.46|-45.43
Cianorte, PR, Brazil|-23.66|-52.60
Itapipoca, CE, Brazil|-3.49|-39.58
Ponta Porã, MS, Brazil|-22.54|-55.73
Estância, SE, Brazil|-11.27|-37.44
Cacoal, RO, Brazil|-11.44|-61.45
São Gabriel, RS, Brazil|-30.34|-54.32
Concórdia, SC, Brazil|-27.23|-52.03
Pacatuba, CE, Brazil|-3.98|-38.62
Viana, ES, Brazil|-20.39|-40.50
São Pedro da Aldeia, RJ, Brazil|-22.84|-42.10
Caicó, RN, Brazil|-6.46|-37.10
Seropédica, RJ, Brazil|-22.74|-43.71
Cabedelo, PB, Brazil|-6.98|-34.83
Manhuaçu, MG, Brazil|-20.26|-42.03
Penápolis, SP, Brazil|-21.42|-50.08
Mairiporã, SP, Brazil|-23.32|-46.59
Montenegro, RS, Brazil|-29.69|-51.46
Ipojuca, PE, Brazil|-8.40|-35.06
Campos do Jordão, SP, Brazil|-22.74|-45.59
Camaquã, RS, Brazil|-30.85|-51.81
Crateús, CE, Brazil|-5.18|-40.68
Manacapuru, AM, Brazil|-3.30|-60.62
Andradina, SP, Brazil|-20.90|-51.38
Barra do Garças, MT, Brazil|-15.89|-52.26
Cascavel, CE, Brazil|-4.13|-38.24
Biguaçu, SC, Brazil|-27.49|-48.66
Batatais, SP, Brazil|-20.89|-47.59
Rio do Sul, SC, Brazil|-27.21|-49.64
Pirapora, MG, Brazil|-17.34|-44.94
Içara, SC, Brazil|-28.71|-49.30
Bezerros, PE, Brazil|-8.23|-35.80
Serra Talhada, PE, Brazil|-7.99|-38.30
Horizonte, CE, Brazil|-4.10|-38.48
Rolândia, PR, Brazil|-23.31|-51.37
Marechal Deodoro, AL, Brazil|-9.71|-35.90
São Roque, SP, Brazil|-23.53|-47.14
Coari, AM, Brazil|-4.08|-63.14
Taquaritinga, SP, Brazil|-21.41|-48.50
Belo Jardim, PE, Brazil|-8.34|-36.42
Benevides, PA, Brazil|-1.36|-48.24
Nova Odessa, SP, Brazil|-22.78|-47.30
Quixadá, CE, Brazil|-4.97|-39.02
Pedro Leopoldo, MG, Brazil|-19.62|-44.04
Porto Ferreira, SP, Brazil|-21.85|-47.48
Balneário Camboriú, SC, Brazil|-26.99|-48.63
Serrinha, BA, Brazil|-11.66|-39.01
Ibitinga, SP, Brazil|-21.76|-48.83
Congonhas, MG, Brazil|-20.51|-43.86
Boituva, SP, Brazil|-23.28|-47.67
União da Vitória, PR, Brazil|-26.23|-51.09
Floriano, PI, Brazil|-6.77|-43.02
Parobé, RS, Brazil|-29.63|-50.83
Cornélio Procópio, PR, Brazil|-23.18|-50.65
Senhor do Bonfim, BA, Brazil|-10.46|-40.19
Ponte Nova, MG, Brazil|-20.42|-42.91
Escada, PE, Brazil|-8.36|-35.22
Taquara, RS, Brazil|-29.65|-50.78
Sousa, PB, Brazil|-6.76|-38.23
Guaxupé, MG, Brazil|-21.31|-46.71
Goianésia, GO, Brazil|-15.32|-49.12
Cruz das Almas, BA, Brazil|-12.67|-39.10
Navegantes, SC, Brazil|-26.90|-48.65
Cosmópolis, SP, Brazil|-22.65|-47.20
Capanema, PA, Brazil|-1.20|-47.18
Jacobina, BA, Brazil|-11.18|-40.51
Itamaraju, BA, Brazil|-17.04|-39.53
Campo Belo, MG, Brazil|-20.90|-45.28
Itaberaba, BA, Brazil|-12.53|-40.31
São José do Rio Pardo, SP, Brazil|-21.60|-46.89
Santo Amaro, BA, Brazil|-12.55|-38.71
Leopoldina, MG, Brazil|-21.53|-42.64
Santiago, RS, Brazil|-29.19|-54.87
Breves, PA, Brazil|-1.68|-50.48
Cachoeiras de Macacu, RJ, Brazil|-22.46|-42.65
Mongaguá, SP, Brazil|-24.09|-46.62
Irati, PR, Brazil|-25.47|-50.65
Registro, SP, Brazil|-24.49|-47.84
Tianguá, CE, Brazil|-3.73|-40.99
Lagarto, SE, Brazil|-10.92|-37.65
Moreno, PE, Brazil|-8.12|-35.09
Mariana, MG, Brazil|-20.38|-43.42
Cametá, PA, Brazil|-2.24|-49.50
Olímpia, SP, Brazil|-20.74|-48.91
Timbaúba, PE, Brazil|-7.51|-35.32
Tefé, AM, Brazil|-3.37|-64.72
Piripiri, PI, Brazil|-4.27|-41.78
Itararé, SP, Brazil|-24.11|-49.33
Ibiporã, PR, Brazil|-23.27|-51.05
Orlândia, SP, Brazil|-20.72|-47.89
Camocim, CE, Brazil|-2.90|-40.84
Mairinque, SP, Brazil|-23.55|-47.18
Indaial, SC, Brazil|-26.90|-49.23
Aracati, CE, Brazil|-4.56|-37.77
Inhumas, GO, Brazil|-16.36|-49.50
Monte Carmelo, MG, Brazil|-18.72|-47.50
Goiana, PE, Brazil|-7.56|-35.00
Cajazeiras, PB, Brazil|-6.89|-38.56
Jales, SP, Brazil|-20.27|-50.55
Guarabira, PB, Brazil|-6.85|-35.49
Três Pontas, MG, Brazil|-21.37|-45.51
Xinguara, PA, Brazil|-7.10|-49.94
Imbituba, SC, Brazil|-28.24|-48.67
Araranguá, SC, Brazil|-28.94|-49.50
Lagoa da Prata, MG, Brazil|-20.02|-45.54
Marechal Cândido Rondon, PR, Brazil|-24.56|-54.06
Canindé, CE, Brazil|-4.36|-39.31
São Joaquim da Barra, SP, Brazil|-20.58|-47.85
Videira, SC, Brazil|-27.01|-51.15
Limoeiro, PE, Brazil|-7.87|-35.45
Salgueiro, PE, Brazil|-8.07|-39.12
Penedo, AL, Brazil|-10.29|-36.59
Castro, PR, Brazil|-24.79|-50.01
Brumado, BA, Brazil|-14.20|-41.67
Rio Negrinho, SC, Brazil|-26.25|-49.52
Pesqueira, PE, Brazil|-8.36|-36.70
Monte Alto, SP, Brazil|-21.26|-48.50
Palmares, PE, Brazil|-8.68|-35.59
Santos Dumont, MG, Brazil|-21.46|-43.55
Pacajus, CE, Brazil|-4.17|-38.46
Jaguaquara, BA, Brazil|-13.53|-39.97
Amparo, SP, Brazil|-22.70|-46.76
Garça, SP, Brazil|-22.21|-49.66
União dos Palmares, AL, Brazil|-9.16|-36.03
Piraquara, PR, Brazil|-25.44|-49.07
São Lourenço, MG, Brazil|-22.12|-45.05
Porto Feliz, SP, Brazil|-23.21|-47.52
Salinópolis, PA, Brazil|-0.61|-47.36
Frutal, MG, Brazil|-20.02|-48.94
São Miguel dos Campos, AL, Brazil|-9.78|-36.09
Sirinhaém, PE, Brazil|-8.59|-35.12
Chapadinha, MA, Brazil|-3.74|-43.36
Bom Jesus da Lapa, BA, Brazil|-13.26|-43.42
Venâncio Aires, RS, Brazil|-29.61|-52.19
Artur Nogueira, SP, Brazil|-22.57|-47.17
Estância Velha, RS, Brazil|-29.65|-51.17
Bom Despacho, MG, Brazil|-19.74|-45.25
Monte Mor, SP, Brazil|-22.95|-47.32
Mafra, SC, Brazil|-26.11|-49.81
Macaíba, RN, Brazil|-5.86|-35.35
Catu, BA, Brazil|-12.35|-38.38
Serrana, SP, Brazil|-21.21|-47.60
Laguna, SC, Brazil|-28.48|-48.78
Russas, CE, Brazil|-4.94|-37.98
Itabirito, MG, Brazil|-20.25|-43.80
Pedreira, SP, Brazil|-22.74|-46.90
Palmas, PR, Brazil|-26.48|-51.99
Paraguaçu Paulista, SP, Brazil|-22.41|-50.58
Mineiros, GO, Brazil|-17.57|-52.55
Pinheiro, MA, Brazil|-2.52|-45.08
Canoinhas, SC, Brazil|-26.18|-50.39
Ipiaú, BA, Brazil|-14.13|-39.74
Presidente Epitácio, SP, Brazil|-21.76|-52.12
Cabreúva, SP, Brazil|-23.31|-47.13
Araripina, PE, Brazil|-7.58|-40.50
Tucumã, PA, Brazil|-6.75|-51.16
Lagoa Santa, MG, Brazil|-19.63|-43.90
Mandaguari, PR, Brazil|-23.55|-51.67
Rio Grande da Serra, SP, Brazil|-23.74|-46.40
Pederneiras, SP, Brazil|-22.35|-48.77
Pôsto Fiscal Rolim de Moura, RO, Brazil|-13.08|-62.28
Nanuque, MG, Brazil|-17.84|-40.35
Espírito Santo do Pinhal, SP, Brazil|-22.12|-46.68
Morada Nova, CE, Brazil|-5.11|-38.37
Diamantina, MG, Brazil|-18.25|-43.60
Santa Cruz do Rio Pardo, SP, Brazil|-22.90|-49.63
Eusébio, CE, Brazil|-3.89|-38.45
Barra Bonita, SP, Brazil|-22.49|-48.56
Capâo Bonito, SP, Brazil|-24.01|-48.35
Beberibe, CE, Brazil|-4.18|-38.13
Ituverava, SP, Brazil|-20.34|-47.78
Dom Pedrito, RS, Brazil|-30.98|-54.67
Itapema, SC, Brazil|-27.09|-48.61
Rosário do Sul, RS, Brazil|-30.26|-54.91
Cristalina, GO, Brazil|-16.77|-47.62
Naviraí, MS, Brazil|-23.07|-54.19
São Francisco do Sul, SC, Brazil|-26.24|-48.64
Vargem Grande do Sul, SP, Brazil|-21.83|-46.89
Coelho Neto, MA, Brazil|-4.26|-43.01
Açu, RN, Brazil|-5.58|-36.91
Paracambi, RJ, Brazil|-22.61|-43.71
Rio Bonito, RJ, Brazil|-22.71|-42.61
Capão da Canoa, RS, Brazil|-29.75|-50.01
Bertioga, SP, Brazil|-23.85|-46.14
Oriximiná, PA, Brazil|-1.77|-55.87
Barreiros, PE, Brazil|-8.82|-35.19
Currais Novos, RN, Brazil|-6.26|-36.52
Capivari, SP, Brazil|-23.00|-47.51
Paraíba do Sul, RJ, Brazil|-22.16|-43.29
Xique Xique, BA, Brazil|-10.82|-42.73
Cerquilho, SP, Brazil|-23.16|-47.74
Aquidauana, MS, Brazil|-20.47|-55.79
Santo Antônio da Platina, PR, Brazil|-23.30|-50.08
Delmiro Gouveia, AL, Brazil|-9.39|-38.00
Poções, BA, Brazil|-14.53|-40.37
Conceição do Coité, BA, Brazil|-11.56|-39.28
Jacarezinho, PR, Brazil|-23.16|-49.97
Itapecuru Mirim, MA, Brazil|-3.39|-44.36
Januária, MG, Brazil|-15.49|-44.36
Tramandaí, RS, Brazil|-29.98|-50.13
Jardinópolis, SP, Brazil|-21.02|-47.76
Oliveira, MG, Brazil|-20.70|-44.83
Itaqui, RS, Brazil|-29.13|-56.55
Osório, RS, Brazil|-29.89|-50.27
Surubim, PE, Brazil|-7.83|-35.75
Itápolis, SP, Brazil|-21.60|-48.81
Paiçandu, PR, Brazil|-23.46|-52.05
Américo Brasiliense, SP, Brazil|-21.72|-48.10
Quixeramobim, CE, Brazil|-5.20|-39.29
Santa Helena de Goiás, GO, Brazil|-17.81|-50.60
Aparecida, SP, Brazil|-22.85|-45.23
São Gotardo, MG, Brazil|-19.31|-46.05
Morrinhos, GO, Brazil|-17.73|-49.10
Coroatá, MA, Brazil|-4.13|-44.12
Guajará Mirim, RO, Brazil|-10.78|-65.34
Guaíra, SP, Brazil|-20.32|-48.31
Medianeira, PR, Brazil|-25.30|-54.09
Tomé Açu, PA, Brazil|-2.42|-48.15
Presidente Venceslau, SP, Brazil|-21.88|-51.84
Barbalha, CE, Brazil|-7.31|-39.30
Além Paraíba, MG, Brazil|-21.89|-42.70
Boa Esperança, MG, Brazil|-21.09|-45.57
Timbó, SC, Brazil|-26.82|-49.27
Santa Isabel, SP, Brazil|-23.32|-46.22
Gaspar, SC, Brazil|-26.93|-48.96
São Manuel, SP, Brazil|-22.73|-48.57
Canela, RS, Brazil|-29.36|-50.81
Arcos, MG, Brazil|-20.28|-45.54
Caeté, MG, Brazil|-19.88|-43.67
Santo Antônio de Pádua, RJ, Brazil|-21.54|-42.18
São Francisco, MG, Brazil|-15.95|-44.86
Machado, MG, Brazil|-21.67|-45.92
Xanxerê, SC, Brazil|-26.88|-52.40
Ilhabela, SP, Brazil|-23.78|-45.36
Torres, RS, Brazil|-29.34|-49.73
Porangatu, GO, Brazil|-13.44|-49.15
Capitão Poço, PA, Brazil|-1.75|-47.06
Cravinhos, SP, Brazil|-21.34|-47.73
Ceará Mirim, RN, Brazil|-5.63|-35.43
Pontal, SP, Brazil|-21.02|-48.04
Coaraci, BA, Brazil|-14.64|-39.55
Salto de Pirapora, SP, Brazil|-23.65|-47.57
Paranaíba, MS, Brazil|-19.68|-51.19
Curitibanos, SC, Brazil|-27.28|-50.58
Bocaiúva, MG, Brazil|-17.11|-43.81
Quirinópolis, GO, Brazil|-18.45|-50.45
Charqueadas, RS, Brazil|-29.95|-51.63
Tietê, SP, Brazil|-23.10|-47.71
Itapagé, CE, Brazil|-3.69|-39.59
Ourilândia do Norte, PA, Brazil|-6.75|-51.08
São Luiz Gonzaga, RS, Brazil|-28.41|-54.96
Campo Maior, PI, Brazil|-4.83|-42.17
Tremembé, SP, Brazil|-22.96|-45.55
Jaguariúna, SP, Brazil|-22.71|-46.99
Coruripe, AL, Brazil|-10.13|-36.18
Barra do Bugres, MT, Brazil|-15.07|-57.18
Humaitá, AM, Brazil|-7.52|-63.03
Tucano, BA, Brazil|-10.96|-38.79
Guapimirim, RJ, Brazil|-22.54|-42.98
Campina Grande do Sul, PR, Brazil|-25.31|-49.06
Louveira, SP, Brazil|-23.09|-46.95
Adamantina, SP, Brazil|-21.69|-51.07
São Sebastião do Passé, BA, Brazil|-12.51|-38.50
Minaçu, GO, Brazil|-13.53|-48.22
Palmeira das Missões, RS, Brazil|-27.90|-53.31
Itaitinga, CE, Brazil|-3.97|-38.53
Matozinhos, MG, Brazil|-19.56|-44.08
Bom Jesus do Itabapoana, RJ, Brazil|-21.13|-41.68
Agudos, SP, Brazil|-22.47|-48.99
Jaguariaíva, PR, Brazil|-24.24|-49.71
Pilar, AL, Brazil|-9.60|-35.96
Vera Cruz, BA, Brazil|-12.63|-41.03
Guariba, SP, Brazil|-21.36|-48.23
Jaraguá, GO, Brazil|-15.76|-49.33
Panambi, RS, Brazil|-28.29|-53.50
Garibaldi, RS, Brazil|-29.26|-51.53
Presidente Dutra, MA, Brazil|-5.29|-44.49
Grajaú, MA, Brazil|-5.82|-46.14
Coxim, MS, Brazil|-18.51|-54.76
Candelária, RS, Brazil|-29.67|-52.79
Novo Horizonte, SP, Brazil|-21.47|-49.22
Uruaçu, GO, Brazil|-14.52|-49.14
Barcarena, PA, Brazil|-1.51|-48.63
Ribeirão, PE, Brazil|-8.51|-35.38
Iturama, MG, Brazil|-19.73|-50.20
Tobias Barreto, SE, Brazil|-11.18|-38.00
Euclides da Cunha, BA, Brazil|-10.51|-39.02
Jaguarão, RS, Brazil|-32.57|-53.38
Ibaté, SP, Brazil|-21.95|-48.00
Bandeirantes, PR, Brazil|-23.11|-50.37
Limoeiro do Norte, CE, Brazil|-5.15|-38.10
Pontes e Lacerda, MT, Brazil|-15.23|-59.34
Almenara, MG, Brazil|-16.18|-40.69
Ouricuri, PE, Brazil|-7.88|-40.08
Vigia, PA, Brazil|-0.86|-48.14
São João dos Inhamuns, CE, Brazil|-6.00|-40.28
Igarapava, SP, Brazil|-20.04|-47.75
Visconde do Rio Branco, MG, Brazil|-21.01|-42.84
Porto União, SC, Brazil|-26.24|-51.08
Bariri, SP, Brazil|-22.07|-48.74
Altos, PI, Brazil|-5.04|-42.46
Santa Rita do Sapucaí, MG, Brazil|-22.25|-45.70
Várzea da Palma, MG, Brazil|-17.60|-44.73
Igrejinha, RS, Brazil|-29.57|-50.79
Barra dos Coqueiros, SE, Brazil|-10.91|-37.04
Pitangueiras, SP, Brazil|-21.01|-48.22
Acaraú, CE, Brazil|-2.89|-40.12
Ubaitaba, BA, Brazil|-14.31|-39.32
Nova Venécia, ES, Brazil|-18.71|-40.40
Icó, CE, Brazil|-6.40|-38.86
São Miguel do Guamá, PA, Brazil|-1.63|-47.48
Iporá, GO, Brazil|-16.44|-51.12
Ribeira do Pombal, BA, Brazil|-10.83|-38.54
São Mateus do Maranhão, MA, Brazil|-4.04|-44.48
Tabatinga, AM, Brazil|-4.23|-69.94
Cândido Mota, SP, Brazil|-22.75|-50.39
João Pinheiro, MG, Brazil|-17.74|-46.17
Jaru, RO, Brazil|-10.44|-62.47
Piedade, SP, Brazil|-23.71|-47.43
José Bonifácio, SP, Brazil|-21.05|-49.69
Bom Conselho, PE, Brazil|-9.17|-36.68
São Fidélis, RJ, Brazil|-21.65|-41.75
São José de Ribamar, MA, Brazil|-2.56|-44.05
Santa Cruz, RN, Brazil|-6.23|-36.02
Santa Vitória do Palmar, RS, Brazil|-33.52|-53.37
Lucas, MT, Brazil|-16.33|-55.93
Mamanguape, PB, Brazil|-6.84|-35.13
Cajati, SP, Brazil|-24.74|-48.12
Brumadinho, MG, Brazil|-20.14|-44.20
Guararapes, SP, Brazil|-21.26|-50.64
Niquelândia, GO, Brazil|-14.47|-48.46
Aguaí, SP, Brazil|-22.06|-46.98
Entre Rios, BA, Brazil|-11.94|-38.08
Brejo Santo, CE, Brazil|-7.49|-38.99
Brejo da Madre de Deus, PE, Brazil|-8.15|-36.37
Piuí, MG, Brazil|-20.47|-45.96
Santo Estêvão, BA, Brazil|-12.43|-39.25
Ipirá, BA, Brazil|-12.16|-39.74
Caetité, BA, Brazil|-14.07|-42.48
Conceição do Araguaia, PA, Brazil|-8.26|-49.27
Taquari, RS, Brazil|-29.80|-51.86
São Pedro, SP, Brazil|-22.55|-47.91
Promissão, SP, Brazil|-21.54|-49.86
Mangaratiba, RJ, Brazil|-22.96|-44.04
Rio Pardo, RS, Brazil|-29.99|-52.38
Aripuanã, MT, Brazil|-9.17|-60.63
Barrinha, SP, Brazil|-21.19|-48.16
Marau, RS, Brazil|-28.45|-52.20
Igarapé Miri, PA, Brazil|-1.98|-48.96
Mucuri, BA, Brazil|-18.09|-39.55
Andradas, MG, Brazil|-22.07|-46.57
Viana, MA, Brazil|-3.22|-45.00
Ouro Branco, MG, Brazil|-20.52|-43.69
Miracema, RJ, Brazil|-21.41|-42.20
Ouro Preto do Oeste, RO, Brazil|-10.75|-62.22
Mata de São João, BA, Brazil|-12.53|-38.30
Ipu, CE, Brazil|-4.32|-40.71
Itaperuçu, PR, Brazil|-25.22|-49.35
Carmo do Paranaíba, MG, Brazil|-19.00|-46.32
Nazaré da Mata, PE, Brazil|-7.74|-35.23
Biritiba Mirim, SP, Brazil|-23.57|-46.04
Rio Branco do Sul, PR, Brazil|-25.19|-49.31
Canavieiras, BA, Brazil|-15.68|-38.95
Alenquer, PA, Brazil|-1.94|-54.74
Arraial do Cabo, RJ, Brazil|-22.97|-42.03
Santana do Ipanema, AL, Brazil|-9.38|-37.25
Descalvado, SP, Brazil|-21.90|-47.62
Piracaia, SP, Brazil|-23.05|-46.36
Marialva, PR, Brazil|-23.48|-51.79
Lago da Pedra, MA, Brazil|-4.29|-45.24
Goiatuba, GO, Brazil|-18.01|-49.35
Granja, CE, Brazil|-3.12|-40.83
Santa Fé do Sul, SP, Brazil|-20.21|-50.93
Santa Cruz das Palmeiras, SP, Brazil|-21.83|-47.25
Ibaiti, PR, Brazil|-23.85|-50.19
Pimenta Bueno, RO, Brazil|-11.67|-61.19
Salinas, MG, Brazil|-16.17|-42.29
Osvaldo Cruz, SP, Brazil|-21.80|-50.88
Cordeirópolis, SP, Brazil|-22.48|-47.46
Lapa, PR, Brazil|-25.77|-49.72
Nazaré, BA, Brazil|-13.04|-39.01
Rancharia, SP, Brazil|-22.23|-50.89
Santana do Paraíso, MG, Brazil|-19.36|-42.57
Marataizes, ES, Brazil|-21.04|-40.82
São Lourenço do Sul, RS, Brazil|-31.37|-51.98
Carangola, MG, Brazil|-20.73|-42.03
Pompéu, MG, Brazil|-19.22|-44.94
Piraju, SP, Brazil|-23.19|-49.38
Morro Agudo, SP, Brazil|-20.73|-48.06
Lajedo, PE, Brazil|-8.66|-36.32
Colinas, MA, Brazil|-6.03|-44.25
Buritizeiro, MG, Brazil|-17.35|-44.96
Afogados da Ingazeira, PE, Brazil|-7.75|-37.64
Ilha Solteira, SP, Brazil|-20.43|-51.34
Óbidos, PA, Brazil|-1.92|-55.52
São Mateus do Sul, PR, Brazil|-25.87|-50.38
Mateus Leme, MG, Brazil|-19.99|-44.43
Pires do Rio, GO, Brazil|-17.30|-48.28
Soledade, RS, Brazil|-28.82|-52.51
São Bento, PB, Brazil|-6.28|-37.75
Santaluz, BA, Brazil|-11.26|-39.37
Boa Viagem, CE, Brazil|-5.13|-39.73
São Francisco do Conde, BA, Brazil|-12.63|-38.68
Santa Rita do Passa Quatro, SP, Brazil|-21.71|-47.48
Acopiara, CE, Brazil|-6.10|-39.45
Juatuba, MG, Brazil|-19.95|-44.34
Lagoa Vermelha, RS, Brazil|-28.21|-51.53
Uruçuca, BA, Brazil|-14.59|-39.28
Tupaciguara, MG, Brazil|-18.59|-48.70
Santa Quitéria, CE, Brazil|-4.33|-40.16
Taiobeiras, MG, Brazil|-15.81|-42.23
Rio Preto da Eva, AM, Brazil|-2.70|-59.70
Socorro, SP, Brazil|-22.59|-46.53
Estrela, RS, Brazil|-28.06|-50.94
Igarapé Açu, PA, Brazil|-1.13|-47.62
Rio Real, BA, Brazil|-11.48|-37.93
Toritama, PE, Brazil|-8.01|-36.06
Campo Formoso, BA, Brazil|-10.51|-40.32
Miguel Pereira, RJ, Brazil|-22.45|-43.47
Capinzal, SC, Brazil|-27.34|-51.61
Propriá, SE, Brazil|-10.21|-36.84
Iguape, SP, Brazil|-24.71|-47.56
Jardim, MS, Brazil|-21.48|-56.14
Tanguá, RJ, Brazil|-22.73|-42.71
Guanhães, MG, Brazil|-18.77|-42.93
Rio das Pedras, SP, Brazil|-22.84|-47.61
São Luís de Montes Belos, GO, Brazil|-16.52|-50.37
São Gonçalo do Amarante, CE, Brazil|-3.61|-38.97
Guararema, SP, Brazil|-23.41|-46.03
Itambé, BA, Brazil|-15.24|-40.62
Joaçaba, SC, Brazil|-27.18|-51.50
Santa Maria da Vitória, BA, Brazil|-13.39|-44.20
Armação de Búzios, RJ, Brazil|-22.75|-41.88
Mirandopólis, SP, Brazil|-21.13|-51.10
Catende, PE, Brazil|-8.67|-35.72
Laranjeiras, SE, Brazil|-10.81|-37.17
Quaraí, RS, Brazil|-30.39|-56.45
Nova Cruz, RN, Brazil|-6.48|-35.43
São João Nepomuceno, MG, Brazil|-21.54|-43.01
Trairi, CE, Brazil|-3.28|-39.27
Jaguaribe, CE, Brazil|-5.89|-38.62
Palotina, PR, Brazil|-24.28|-53.84
Rio Negro, PR, Brazil|-26.11|-49.80
Forquilhinha, SC, Brazil|-28.75|-49.47
Pindaré Mirim, MA, Brazil|-3.61|-45.34
Santa Luzia, MA, Brazil|-7.64|-47.22
Ibiúna, SP, Brazil|-23.66|-47.22
Monte Alegre, PA, Brazil|-2.00|-54.08
Goianira, GO, Brazil|-16.50|-49.43
Campo Verde, MS, Brazil|-20.42|-54.07
Dois Vizinhos, PR, Brazil|-25.73|-53.06
Igaraçu do Tietê, SP, Brazil|-22.51|-48.56
Jaciara, MT, Brazil|-15.97|-54.97
Caxambu, MG, Brazil|-21.98|-44.93
Maracaju, MS, Brazil|-21.61|-55.17
Iaçu, BA, Brazil|-12.77|-40.21
Coromandel, MG, Brazil|-18.47|-47.20
Serra Negra, SP, Brazil|-22.61|-46.70
Una, BA, Brazil|-15.29|-39.08
Jaguarari, BA, Brazil|-10.26|-40.20
Santo Antônio do Monte, MG, Brazil|-20.09|-45.29
Águas Belas, PE, Brazil|-9.11|-37.12
Campos Novos, SC, Brazil|-27.40|-51.23
Pereira Barreto, SP, Brazil|-20.64|-51.11
Amargosa, BA, Brazil|-13.03|-39.60
Casa Branca, SP, Brazil|-21.77|-47.09
Tijucas, SC, Brazil|-27.24|-48.63
Maués, AM, Brazil|-3.38|-57.72
Baturité, CE, Brazil|-4.33|-38.88
Muritiba, BA, Brazil|-12.92|-39.25
Barão de Cocais, MG, Brazil|-19.95|-43.49
Braço do Norte, SC, Brazil|-28.27|-49.17
Itaí, SP, Brazil|-23.42|-49.09
Campos Gerais, MG, Brazil|-21.23|-45.76
Posto da Mata, BA, Brazil|-17.89|-39.86
Itaberaí, GO, Brazil|-16.02|-49.81
Corinto, MG, Brazil|-18.38|-44.46
Maracás, BA, Brazil|-13.44|-40.43
Pedro II, PI, Brazil|-4.42|-41.46
Cururupu, MA, Brazil|-1.83|-44.87
Araçuaí, MG, Brazil|-16.85|-42.07
Nova Russas, CE, Brazil|-4.71|-40.56
Pomerode, SC, Brazil|-26.74|-49.18
Nerópolis, GO, Brazil|-16.41|-49.22
Várzea Alegre, CE, Brazil|-5.35|-40.38
Teutônia, RS, Brazil|-29.45|-51.81
Cláudio, MG, Brazil|-20.44|-44.77
Guaiúba, CE, Brazil|-4.04|-38.64
Jaguaruana, CE, Brazil|-4.83|-37.78
Pombal, PB, Brazil|-6.77|-37.80
Pirapozinho, SP, Brazil|-22.28|-51.50
Morro do Chapéu, BA, Brazil|-11.55|-41.16
Álvares Machado, SP, Brazil|-22.08|-51.47
Barras, PI, Brazil|-4.24|-42.29
Conceição do Jacuípe, BA, Brazil|-12.32|-38.77
Gandu, BA, Brazil|-13.74|-39.49
Moju, PA, Brazil|-1.88|-48.77
Taquarituba, SP, Brazil|-23.53|-49.24
Poconé, MT, Brazil|-16.26|-56.62
Santa Rosa de Viterbo, SP, Brazil|-21.47|-47.36
José de Freitas, PI, Brazil|-4.76|-42.58
Igarapé, MG, Brazil|-20.07|-44.30
Guaramirim, SC, Brazil|-26.47|-49.00
Vargem Grande, MA, Brazil|-3.54|-43.92
Cambará, PR, Brazil|-23.05|-50.07
Conchal, SP, Brazil|-22.33|-47.17
Portel, PA, Brazil|-1.94|-50.82
Itupiranga, PA, Brazil|-5.13|-49.33
Laranjal Paulista, SP, Brazil|-23.05|-47.84
Cambuí, MG, Brazil|-22.61|-46.06
Paracuru, CE, Brazil|-3.41|-39.03
Vassouras, RJ, Brazil|-22.40|-43.66
Ruy Barbosa, BA, Brazil|-12.28|-40.49
Oeiras, PI, Brazil|-7.03|-42.13
Três Coroas, RS, Brazil|-29.52|-50.78
Portão, RS, Brazil|-29.70|-51.24
Esperantina, PI, Brazil|-3.90|-42.23
Ribeirão da Ilha, SC, Brazil|-27.70|-48.53
Freguesia do Ribeirao da Ilha, SC, Brazil|-27.72|-48.56
Dois Córregos, SP, Brazil|-22.37|-48.38
Maragogipe, BA, Brazil|-12.78|-38.92
Pedra Azul, MG, Brazil|-16.01|-41.30
Frederico Westphalen, RS, Brazil|-27.36|-53.39
Barra, BA, Brazil|-11.09|-43.14
Sarzedo, MG, Brazil|-20.04|-44.14
Barra de São Francisco, ES, Brazil|-18.75|-40.89
Paty do Alferes, RJ, Brazil|-22.43|-43.42
Nova Xavantina, MT, Brazil|-14.66|-52.36
São João da Barra, RJ, Brazil|-21.64|-41.05
Itupeva, SP, Brazil|-23.15|-47.06
Jatobá, PE, Brazil|-9.18|-38.27
São Luís do Quitunde, AL, Brazil|-9.32|-35.56
Flores da Cunha, RS, Brazil|-29.03|-51.18
Sena Madureira, AC, Brazil|-9.06|-68.67
Almeirim, PA, Brazil|-1.52|-52.58
Colorado, PR, Brazil|-22.84|-51.97
São Pedro, RJ, Brazil|-22.42|-42.97
Murici, AL, Brazil|-9.31|-35.94
Júlio de Castilhos, RS, Brazil|-29.23|-53.68
Abaeté, MG, Brazil|-19.16|-45.45
Buíque, PE, Brazil|-8.62|-37.16
Castelo, ES, Brazil|-20.60|-41.18
Canguçu, RS, Brazil|-31.39|-52.68
Astorga, PR, Brazil|-23.23|-51.67
Itaparica, BA, Brazil|-12.89|-38.68
Nova Viçosa, BA, Brazil|-17.89|-39.37
Penha, SC, Brazil|-26.77|-48.65
Capelinha, MG, Brazil|-17.69|-42.52
Pedra Branca, CE, Brazil|-5.45|-39.72
Guaporé, RS, Brazil|-28.85|-51.89
Posse, GO, Brazil|-14.09|-46.37
Campinas, SC, Brazil|-27.59|-48.61`;

export const CITIES: readonly City[] = ROWS.split("\n").map((row) => {
  const [name = "", lat, lon] = row.split("|");
  return { name, lat: Number(lat), lon: Number(lon) };
});
