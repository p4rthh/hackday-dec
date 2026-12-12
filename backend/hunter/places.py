"""Bundled Indian states, union territories, districts, cities, and major corridors/lakes."""

from __future__ import annotations

import re

# States, UTs, major cities, districts, and prominent public-works corridors/lakes across India.
INDIAN_PLACES: tuple[str, ...] = (
    # States & UTs
    "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat",
    "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh",
    "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Orissa", "Punjab",
    "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand",
    "Uttaranchal", "West Bengal", "Andaman and Nicobar", "Chandigarh", "Dadra and Nagar Haveli",
    "Daman and Diu", "Delhi", "New Delhi", "Jammu and Kashmir", "Jammu", "Kashmir", "Ladakh",
    "Lakshadweep", "Puducherry", "Pondicherry",
    # Major metros & notable corridors/lakes
    "Bengaluru", "Bangalore", "Bellandur", "Varthur", "Hebbal", "Ulsoor", "Agara", "Madiwala",
    "Yelahanka", "Whitefield", "Electronic City", "Byappanahalli", "Mahadevapura", "Bommanahalli",
    "Mumbai", "Bombay", "Navi Mumbai", "Thane", "Kalyan", "Dombivli", "Vasai", "Virar", "Panvel",
    "Kolkata", "Calcutta", "Howrah", "Salt Lake", "Siliguri", "Asansol", "Durgapur",
    "Chennai", "Madras", "Tambaram", "Coimbatore", "Madurai", "Tiruchirappalli", "Salem", "Erode",
    "Hyderabad", "Secunderabad", "Hussain Sagar", "Musi", "Cyberabad", "Warangal", "Karimnagar",
    "Pune", "Pimpri", "Chinchwad", "Nagpur", "Nashik", "Aurangabad", "Chhatrapati Sambhajinagar",
    "Solapur", "Kolhapur", "Amravati", "Nanded", "Sangli", "Satara", "Jalgaon", "Akola", "Latur",
    "Ahmedabad", "Surat", "Vadodara", "Rajkot", "Bhavnagar", "Jamnagar", "Junagadh", "Gandhinagar",
    "Jaipur", "Jodhpur", "Udaipur", "Ajmer", "Bikaner", "Alwar", "Bharatpur", "Bhilwara", "Sikar",
    "Lucknow", "Kanpur", "Prayagraj", "Allahabad", "Varanasi", "Agra", "Meerut", "Ghaziabad",
    "Noida", "Greater Noida", "Gurugram", "Gurgaon", "Faridabad", "Sonipat", "Panipat", "Karnal",
    "Ganga Expressway", "Yamuna Expressway", "Purvanchal Expressway", "Bundelkhand Expressway",
    "Gorakhpur Link Expressway", "Dwarka Expressway", "Samruddhi Mahamarg", "Delhi Mumbai Expressway",
    # Uttar Pradesh districts
    "Hardoi", "Shahjahanpur", "Budaun", "Amroha", "Sambhal", "Bulandshahr", "Hapur", "Unnao",
    "Raebareli", "Pratapgarh", "Bareilly", "Sitapur", "Lakhimpur Kheri", "Aligarh", "Mathura",
    "Firozabad", "Mainpuri", "Etawah", "Auraiya", "Kannauj", "Farrukhabad", "Kanpur Dehat",
    "Fatehpur", "Kaushambi", "Mirzapur", "Sonbhadra", "Bhadohi", "Jaunpur", "Azamgarh",
    "Ballia", "Ghazipur", "Chandauli", "Gorakhpur", "Deoria", "Kushinagar", "Maharajganj",
    "Siddharthnagar", "Sant Kabir Nagar", "Ayodhya", "Faizabad", "Sultanpur", "Amethi",
    "Barabanki", "Bahraich", "Shravasti", "Balrampur", "Saharanpur", "Muzaffarnagar", "Shamli",
    "Baghpat", "Bijnor", "Moradabad", "Rampur", "Pilibhit", "Jhansi", "Lalitpur", "Jalaun",
    "Chitrakoot", "Mahoba", "Kasganj", "Hathras", "Ambedkar Nagar",
    # Bihar & Jharkhand
    "Patna", "Muzaffarpur", "Bhagalpur", "Darbhanga", "Purnia", "Begusarai", "Katihar", "Munger",
    "Chapra", "Saran", "Siwan", "Gopalganj", "Samastipur", "Madhubani", "Sitamarhi", "Saharsa",
    "Supaul", "Madhepura", "Kishanganj", "Araria", "Vaishali", "Hajipur", "Nalanda", "Bihar Sharif",
    "Nawada", "Aurangabad", "Rohtas", "Sasaram", "Kaimur", "Buxar", "Bhojpur", "Motihari",
    "East Champaran", "West Champaran", "Bettiah", "Sheohar", "Lakhisarai", "Sheikhpura",
    "Khagaria", "Ranchi", "Jamshedpur", "Dhanbad", "Bokaro", "Hazaribagh", "Deoghar", "Dumka",
    "Giridih", "Palamu", "Ramgarh", "Chaibasa", "Gumla", "Lohardaga", "Koderma", "Chatra",
    # Madhya Pradesh & Chhattisgarh
    "Bhopal", "Indore", "Jabalpur", "Gwalior", "Ujjain", "Ratlam", "Dewas", "Sehore", "Vidisha",
    "Raisen", "Hoshangabad", "Narmadapuram", "Betul", "Harda", "Khandwa", "Khargone", "Barwani",
    "Jhabua", "Alirajpur", "Neemuch", "Mandsaur", "Shajapur", "Agar Malwa", "Rajgarh", "Guna",
    "Ashoknagar", "Shivpuri", "Datia", "Tikamgarh", "Niwari", "Chhatarpur", "Chhindwara", "Seoni",
    "Balaghat", "Mandla", "Dindori", "Narsinghpur", "Singrauli", "Shahdol", "Anuppur", "Umaria",
    "Raipur", "Bilaspur", "Durg", "Bhilai", "Korba", "Rajnandgaon", "Raigarh", "Jagdalpur",
    "Bastar", "Ambikapur", "Surguja", "Dhamtari", "Mahasamund", "Janjgir", "Kanker", "Dantewada",
    # Karnataka, Kerala, TN, AP, Telangana
    "Mysuru", "Mysore", "Mangaluru", "Mangalore", "Hubballi", "Dharwad", "Belagavi", "Belgaum",
    "Kalaburagi", "Gulbarga", "Ballari", "Bellary", "Vijayapura", "Bijapur", "Shivamogga",
    "Shimoga", "Tumakuru", "Tumkur", "Davangere", "Udupi", "Hassan", "Mandya", "Kolar",
    "Chikkaballapur", "Ramanagara", "Bidar", "Raichur", "Koppal", "Gadag", "Haveri", "Chitradurga",
    "Chikkamagaluru", "Kodagu", "Bagalkot", "Yadgir", "Uttara Kannada", "Dakshina Kannada",
    "Thiruvananthapuram", "Trivandrum", "Kochi", "Ernakulam", "Kozhikode", "Calicut", "Thrissur",
    "Kollam", "Alappuzha", "Palakkad", "Malappuram", "Kannur", "Kottayam", "Idukki", "Pathanamthitta",
    "Wayanad", "Kasaragod", "Tirunelveli", "Thoothukudi", "Vellore", "Thanjavur", "Kanchipuram",
    "Tiruppur", "Dindigul", "Cuddalore", "Nagapattinam", "Villupuram", "Kanyakumari", "Nagercoil",
    "Karur", "Namakkal", "Dharmapuri", "Krishnagiri", "Tiruvannamalai", "Sivaganga", "Ramanathapuram",
    "Virudhunagar", "Theni", "Nilgiris", "Ooty", "Pudukkottai", "Ariyalur", "Perambalur", "Ranipet",
    "Visakhapatnam", "Vijayawada", "Guntur", "Tirupati", "Nellore", "Kurnool", "Rajahmundry",
    "Kakinada", "Anantapur", "Kadapa", "Chittoor", "Ongole", "Prakasam", "Eluru", "Srikakulam",
    "Vizianagaram", "Nizamabad", "Khammam", "Nalgonda", "Mahbubnagar", "Adilabad", "Sangareddy",
    "Medak", "Siddipet", "Suryapet", "Jagtial", "Mancherial", "Kamareddy", "Vikarabad", "Rangareddy",
    # Gujarat, Maharashtra, Rajasthan, Goa
    "Vadodara", "Anand", "Kheda", "Nadiad", "Bharuch", "Ankleshwar", "Navsari", "Valsad", "Vapi",
    "Mehsana", "Patan", "Banaskantha", "Sabarkantha", "Panchmahal", "Dahod", "Surendranagar",
    "Morbi", "Porbandar", "Amreli", "Kutch", "Bhuj", "Gandhidham", "Veraval", "Botad", "Tapi",
    "Ratnagiri", "Sindhudurg", "Raigad", "Alibag", "Ahmednagar", "Dhule", "Nandurbar", "Jalna",
    "Parbhani", "Hingoli", "Buldhana", "Washim", "Yavatmal", "Wardha", "Bhandara", "Gondia",
    "Chandrapur", "Gadchiroli", "Osmanabad", "Dharashiv", "Barmer", "Jaisalmer", "Nagaur",
    "Churu", "Jhunjhunu", "Hanumangarh", "Sri Ganganagar", "Dausa", "Karauli", "Dholpur",
    "Sawai Madhopur", "Tonk", "Jhalawar", "Baran", "Chittorgarh", "Rajsamand", "Dungarpur",
    "Banswara", "Jalore", "Panaji", "Margao", "Vasco", "Mapusa",
    # Punjab, Haryana, HP, Uttarakhand, J&K
    "Amritsar", "Ludhiana", "Jalandhar", "Patiala", "Bathinda", "Mohali", "Pathankot", "Hoshiarpur",
    "Moga", "Ferozepur", "Fazilka", "Muktsar", "Sangrur", "Barnala", "Mansa", "Kapurthala",
    "Rupnagar", "Gurdaspur", "Tarn Taran", "Ambala", "Rohtak", "Hisar", "Panchkula", "Yamunanagar",
    "Kurukshetra", "Kaithal", "Jind", "Bhiwani", "Sirsa", "Fatehabad", "Rewari", "Mahendragarh",
    "Jhajjar", "Palwal", "Nuh", "Mewat", "Shimla", "Dharamshala", "Kangra", "Kullu", "Manali",
    "Solan", "Sirmaur", "Bilaspur", "Kinnaur", "Lahaul", "Spiti", "Hamirpur", "Dehradun",
    "Haridwar", "Rishikesh", "Nainital", "Haldwani", "Udham Singh Nagar", "Rudrapur", "Almora",
    "Pithoragarh", "Chamoli", "Tehri", "Pauri", "Uttarkashi", "Champawat", "Bageshwar",
    "Srinagar", "Anantnag", "Baramulla", "Pulwama", "Kupwara", "Budgam", "Udhampur", "Kathua",
    "Rajouri", "Poonch", "Doda", "Leh", "Kargil",
    # East & Northeast
    "Bhubaneswar", "Cuttack", "Rourkela", "Puri", "Berhampur", "Sambalpur", "Balasore", "Bhadrak",
    "Baripada", "Mayurbhanj", "Koraput", "Kalahandi", "Bolangir", "Angul", "Dhenkanal", "Jajpur",
    "Kendrapara", "Ganjam", "Rayagada", "Kharagpur", "Midnapore", "Bardhaman", "Hooghly",
    "Murshidabad", "Malda", "Jalpaiguri", "Darjeeling", "Kalimpong", "Cooch Behar", "Alipurduar",
    "Bankura", "Purulia", "Birbhum", "North 24 Parganas", "South 24 Parganas", "Guwahati",
    "Kamrup", "Dibrugarh", "Jorhat", "Silchar", "Cachar", "Tezpur", "Sonitpur", "Nagaon",
    "Tinsukia", "Sivasagar", "Barpeta", "Dhubri", "Goalpara", "Bongaigaon", "Kokrajhar",
    "Agartala", "Imphal", "Shillong", "Aizawl", "Kohima", "Dimapur", "Itanagar", "Gangtok",
)

# Short names that overlap common English words: require initial capital letter.
_CASE_SENSITIVE_PLACES: tuple[str, ...] = (
    "Arrah", "Banda", "Banka", "Basti", "Bid", "Beed", "Bundi", "Chamba", "Daman", "Damoh",
    "Dhar", "Etah", "Gaya", "Gonda", "Jamui", "Katni", "Kheri", "Kota", "Latur", "Mandi",
    "Mau", "Morena", "Nadia", "Pali", "Panna", "Rewa", "Sagar", "Satna", "Sidhi", "Sirohi",
    "Una", "Unnao",
)

# Two/three-letter uppercase state/region codes.
_UPPER_CODES: tuple[str, ...] = ("UP", "MP", "AP", "TN", "WB", "HP", "J&K", "NCR")

_CI_PATTERN = re.compile(
    r"\b(" + "|".join(re.escape(p) for p in sorted(INDIAN_PLACES, key=len, reverse=True)) + r")\b",
    re.I,
)
_CS_PATTERN = re.compile(
    r"\b(" + "|".join(re.escape(p) for p in sorted(_CASE_SENSITIVE_PLACES, key=len, reverse=True)) + r")\b"
)
_UPPER_PATTERN = re.compile(
    r"\b(" + "|".join(re.escape(p) for p in _UPPER_CODES) + r")\b"
)


def find_indian_places(text: str) -> list[str]:
    """Return deduplicated Indian place matches found in ``text``, in order of appearance."""
    hits: list[tuple[int, str]] = []
    for pattern in (_CI_PATTERN, _CS_PATTERN, _UPPER_PATTERN):
        for match in pattern.finditer(text):
            hits.append((match.start(), match.group(0)))
    hits.sort(key=lambda item: item[0])
    seen: set[str] = set()
    out: list[str] = []
    for _, value in hits:
        key = value.casefold()
        if key not in seen:
            seen.add(key)
            out.append(value)
    return out
